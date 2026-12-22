// The same runtime accepts a local Ollama model or a configured hosted provider.
export function createModel({url, model, apiKey = '', timeoutMs = 90000, maxTokens = 1800, temperature = 0.5, onUsage} = {}) {
  if (!url || !model || /gemma/i.test(model)) return null;
  const endpoint = new URL(url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (endpoint.protocol !== 'https:' && !local) {
    throw new Error('Remote AI connections require HTTPS');
  }
  return async function generate({system, input, schema, signal}) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', ...(apiKey ? {Authorization: `Bearer ${apiKey}`} : {})},
      body: JSON.stringify({
        model,
        messages: [{role: 'system', content: system}, {role: 'user', content: JSON.stringify(input)}],
        ...(local && schema ? {response_format:{type:'json_schema',json_schema:{name:'loopy_reply',schema}}} : {}),
        stream: false,
        max_tokens: maxTokens,
        temperature
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    });
    if (!response.ok) throw new Error(`AI service returned ${response.status}. Try again shortly.`);
    const result = await response.json();
    onUsage?.(result.usage);
    const text = result.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('The AI service returned an empty reply. Please retry.');
    return text.trim().slice(0, 18000);
  };
}

// Only installed, on-device Ollama models. Never inherit a hosted chat endpoint.
export function localDirector(model,onUsage){
  if(!model)return null;
  if(model===qwenTag)return process.env.NODE_ENV==='production'?null:localQwen(onUsage);
  if(model!=='qwen2.5-coder:7b')throw Error('Choose an installed local Spark model');
  return createModel({url:'http://127.0.0.1:11434/v1/chat/completions',model,
    timeoutMs:90000,maxTokens:180,temperature:0,onUsage});
}

export const qwenTag='qwen3.5:4b';
export const qwenOptions=Object.freeze({temperature:0,num_ctx:4096,num_predict:180});
export function localQwen(onUsage){
  const generate=async ({system,input,images,schema,signal})=>{
    const deadline=AbortSignal.any([signal,AbortSignal.timeout(90000)]);
    const info=await fetch('http://127.0.0.1:11434/api/show',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model:qwenTag}),signal:deadline
    });
    if(!info.ok)throw Error('Qwen weights unavailable');
    const details=await info.json();
    if(details.remote_model||details.remote_host||!details.model_info?.['general.architecture']||
       (images&&!details.capabilities?.includes('vision')))throw Error('Local Qwen capability unavailable');
    const response=await fetch('http://127.0.0.1:11434/api/chat',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model:qwenTag,stream:false,think:false,format:schema,options:qwenOptions,
        messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(input),images}]}),
      signal:deadline
    });
    if(!response.ok)throw Error('Ollama HTTP '+response.status);
    const result=await response.json();
    if(result.model!==qwenTag||!result.done||result.done_reason==='length'||!result.message?.content)
      throw Error('Incomplete or unexpected local model response');
    onUsage?.({prompt_tokens:result.prompt_eval_count,completion_tokens:result.eval_count,load_ms:result.load_duration/1e6});
    return result.message.content;
  };
  return Object.assign(generate,{visual:true});
}

// Disabled unless a server operator supplies BOTH an approved model and a
// reviewed transport. No default endpoint, credentials or runtime registration.
// Only send an explicitly released text brief, never raw timeline media.
export function premiumPlanner({provider,model,authorize,transport}={}){
  if(!['anthropic','openai'].includes(provider)||typeof model!=='string'||!model.trim()||
     typeof authorize!=='function'||typeof transport!=='function')throw Error('Planner disabled');
  return async ({brief,signal})=>{
    if(typeof brief!=='string'||!brief.trim()||brief.length>4000)throw Error('Text brief required');
    const deadline=AbortSignal.any([signal,AbortSignal.timeout(30000)].filter(Boolean));
    if(await authorize({provider,model,brief,signal:deadline})!==true)throw Error('Planner not authorized');
    deadline.throwIfAborted();
    const task='Recommend one of tight, proof, manual. Return only the name. Choose manual when uncertain.';
    const body=provider==='anthropic'?
      {model,system:task,max_tokens:32,messages:[{role:'user',content:brief}]}:
      {model,instructions:task,input:brief,max_output_tokens:32,store:false};
    const result=await transport({provider,body,signal:deadline});
    deadline.throwIfAborted();
    const answer=provider==='anthropic'?result?.content?.[0]?.text:result?.output_text;
    return ['tight','proof'].includes(answer?.trim())?answer.trim():'manual';
  };
}

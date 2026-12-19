// The same runtime accepts a local Ollama model or a configured hosted provider.
export function createModel({url, model, apiKey = '', timeoutMs = 90000, maxTokens = 1800, temperature = 0.5, onUsage} = {}) {
  if (!url || !model) return null;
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
  if(!['qwen2.5-coder:7b','gemma3:1b'].includes(model))throw Error('Choose an installed local Spark model');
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

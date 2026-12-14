// The same runtime accepts a local Ollama model or a configured hosted provider.
export function createModel({url, model, apiKey = '', timeoutMs = 90000} = {}) {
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
        max_tokens: 1800,
        temperature: 0.5
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    });
    if (!response.ok) throw new Error(`AI service returned ${response.status}. Try again shortly.`);
    const result = await response.json();
    const text = result.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('The AI service returned an empty reply. Please retry.');
    return text.trim().slice(0, 18000);
  };
}

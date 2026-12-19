import {readFileSync,writeFileSync} from 'node:fs';

const dir='artifacts/gemma/';
const out=['# Local Spark planner evaluation','',
  'The scores compare unmodified model choices against intent. Raw model output and the server decision are separate columns. Requests are stateless except for the prior decision on corrections. Unavailable compound proposals are replaced **only as correction inputs** with the approved fixture decision. No output is repaired.','',
  'The model received authored notes, source IDs, time ranges, captions and a fixture transcript. It received no pixels or audio. Controls without notes use equivalent timing metadata for the tone cards.',''];
for(const phase of ['initial','revised','holdout']){
  const {runs,weights,runner,loaded,plannerSHA256}=JSON.parse(readFileSync(dir+phase+'.json'));
  const warm=runs.filter(r=>!r.cold).map(r=>r.ms).sort((a,b)=>a-b);
  const median=(warm[Math.floor(warm.length/2)]+warm[Math.floor((warm.length-1)/2)])/2;
  const count=f=>runs.filter(f).length;
  const needless=count(r=>r.answer?.status==='needs_input'&&!['missing','ambiguous'].includes(r.key));
  out.push('## '+phase,'',`Ollama ${runner.version} • ${weights.name} • ${weights.details.quantization_level} • loaded context ${loaded.context_length} • temperature 0 • 180 output tokens • 90 s timeout • JSON schema • no retry`,'',
    'Planner SHA-256 `'+plannerSHA256+'`','',
    `Correct ${count(r=>r.correct)}/${runs.length}. Schema valid ${count(r=>r.schema)}/${runs.length}. Timeouts ${count(r=>r.error==='TimeoutError')}. Unnecessary clarification decisions ${needless}. Seeded corrections ${count(r=>r.priorSource)}.`,'',
    `Cold calls (ms) ${runs.filter(r=>r.cold).map(r=>r.ms).join(', ')||'none'}. Warm n=${warm.length}, median ${median} ms, range ${warm.at(0)}–${warm.at(-1)} ms.`,'',
    '| Trial | Case | Expected | Raw status / visual / captions / grade | Server | Score | ms | Tokens in/out |',
    '|---|---|---|---|---|---|---:|---:|');
  for(const r of runs){
    const a=r.answer;
    out.push(`| ${r.trial} | ${r.key}${r.priorSource?' (seeded)':''} | ${r.expected} | ${a?[a.status,a.opening,a.caption,a.grade].join(' / '):r.error} | ${r.validated||'rejected'} | ${r.correct?'pass':'fail'} | ${r.ms} | ${r.usage?.prompt_tokens}/${r.usage?.completion_tokens} |`);
  }
  out.push('');
}
writeFileSync(dir+'scores.md',out.join('\n'));

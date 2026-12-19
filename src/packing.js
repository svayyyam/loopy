import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export const packing=[
  ['setup','Long setup. Empty bag with no contents visible.'],
  ['packed','Closed packed bag. Shows the exterior but hides the contents.'],
  ['overhead','Overhead open bag. Tee, water bottle and wallet visible together from the start.']
].map(([id,note],i)=>({id,note,bytes:readFileSync(new URL('../fixtures/packing/'+(i+1)+'.mp4',import.meta.url))}));

export function observation(uid,asset){
  return packing.find(item=>createHash('sha256').update(uid).update(item.bytes).digest('hex')===asset);
}

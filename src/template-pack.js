const slot=(id,label,text)=>Object.freeze({id,label,text});

export const proofFirst=Object.freeze({
  id:'proof-first-product',version:1,
  slots:Object.freeze([
    slot('proof','Visible result or demonstration','See the result'),
    slot('product','Product in use','How it works'),
    slot('detail','Close-up of a product detail','A closer look')
  ])
});

export function templatePack(ref,fail){
  if(ref?.id!==proofFirst.id||ref?.version!==proofFirst.version)
    fail(422,'Unknown template version.');
  return proofFirst;
}

export function validateTemplate(ref,rows,clips,locked,fail){
  const pack=templatePack(ref,fail);
  if(!locked)fail(422,'Keep the template soundtrack and total length locked.');
  if(!Array.isArray(rows)||rows.length!==pack.slots.length||
     pack.slots.some((slot,index)=>rows[index]?.slotId!==slot.id))
    fail(422,'Use the required template slots in order.');
  const assets=rows.map(row=>clips[row.source]?.asset);
  if(assets.some(asset=>!asset)||new Set(assets).size!==pack.slots.length)
    fail(422,'No proof preview. Assign a distinct owned clip to each required shot.');
  return {id:pack.id,version:pack.version,slotIds:pack.slots.map(slot=>slot.id)};
}

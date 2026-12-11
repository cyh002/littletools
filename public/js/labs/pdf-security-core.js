// Fixed CLI templates; user data never becomes a free-form command or filename.
export const PDF_LIMIT=32*1048576,PDF_OUTPUT_LIMIT=64*1048576;
export const QPDF_MODES=['pdf-protect','pdf-unlock','pdf-password','pdf-compress'];
const enc=new TextEncoder();
export function pdfPassword(value,newPassword=false){
  if(typeof value!=='string'||value.includes('\0')||enc.encode(value).length>127)throw Error('PDF password must be at most 127 UTF-8 bytes, without NUL.');
  if(newPassword&&Array.from(value).length<12)throw Error('Use a new password of at least 12 characters.');
  return value;
}
export function qpdfArgs(mode,{oldPassword='',newPassword='',confirmPassword=''}={}){
  if(!QPDF_MODES.includes(mode))throw Error('Unknown PDF operation.');
  if(mode==='pdf-compress')return ['/input.pdf','--object-streams=generate','--recompress-flate','--compression-level=9','/output.pdf'];
  if(mode==='pdf-unlock')return ['--password='+pdfPassword(oldPassword),'--decrypt','/input.pdf','/output.pdf'];
  const p=pdfPassword(newPassword,true);if(p!==confirmPassword)throw Error('New passwords do not match.');
  const args=mode==='pdf-password'?['--password='+pdfPassword(oldPassword)]:[];
  // A prefixed argument cannot be interpreted as @file or another CLI flag.
  return [...args,'/input.pdf','--encrypt','--user-password='+p,'--owner-password='+p,'--bits=256','--','/output.pdf'];
}
export function selectionForEdit(indices,count,kind){
  const selected=[...new Set(indices)];if(!selected.length||selected.some(i=>!Number.isInteger(i)||i<0||i>=count))throw Error('Select valid pages.');
  if(kind==='delete'&&selected.length===count)throw Error('Cannot delete every page.');
  return selected;
}

// Runtime optional module lookup also works for local-only projects without a published cloud manifest.
declare const require: (id:string)=>any
export const cloud=['get']
export function get(){try{return {available:typeof require('./gro'+'wth.ts').add==='function'}}catch{return {available:false}}}

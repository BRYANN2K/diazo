import * as O from './titleFit.old.ts'
import * as A from '../../src/lib/titleFit.ts'
let seed=137; const r=(n:number)=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n}
const shape={full:12,mark:12}
const tally:any={A:{level:0,checks:0}}; const ex:any={A:[],B:[]}
let cases=0
for(let i=0;i<1000;i++){
  const parts:any[]=[]
  if(r(2))parts.push({full:11,mark:11,leaves:3})
  if(r(2))parts.push({full:60+r(40),mark:12,leaves:2})
  if(r(2))parts.push({full:13,mark:13,leaves:2})
  if(r(2))parts.push({full:40+r(150),mark:10})
  parts.push(shape)
  const has=r(2); const s={name:5+r(220),parts,checks:has?90+r(150):0,checksShort:has?45+r(40):0}
  for(let w=10;w<=600;w++){cases++
    const ol=O.titleLevel(s,w), want=ol===6?4:Math.min(ol,3), oc=O.checksFit(s,w)
    for(const [k,M] of [['A',A]] as any){
      const l=M.titleLevel(s,w),c=M.checksFit(s,w)
      if(l!==want){tally[k].level++; if(ex[k].length<3)ex[k].push({w,s,ol,l})}
      if(c!==oc)tally[k].checks++
    }}}
console.log(cases,JSON.stringify(tally)); console.log(JSON.stringify(ex.A[0] ?? "no difference"))

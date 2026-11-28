import { fracturePose, type Section, type TibiaModel } from './model';

// A frontal projection of the same atlas cross-sections and the same implant path as the 3D scene.
export function TibiaDiagram({model,time}:{model:TibiaModel;time:number}) {
  const {length,cut,sections}=model, pose=fracturePose(time);
  const x=(v:number)=>250+(v-cut.center.x)*480/length;
  const y=(v:number)=>34+(model.part.bounds[1][1]-v)*480/length;
  const outline=(rows:Section[])=>[...rows.map(s=>[x(s.left),y(s.y)]),...rows.slice().reverse().map(s=>[x(s.right),y(s.y)])].map(p=>p.join(',')).join(' ');
  const dx=model.displacement.x*pose.offset*480/length, dy=-model.displacement.y*pose.offset*480/length;
  const path=model.nail.map((v,i)=>(i?'L':'M')+x(v.x)+' '+y(v.y)).join(' ');
  const label=(text:string,atX:number,atY:number,endX:number,endY:number)=><g className="tibia-callout">
    <path d={`M${atX} ${atY} L${endX-10} ${endY} h10`}/><circle cx={atX} cy={atY} r="2.6"/>
    <text x={endX+4} y={endY+5}>{text}</text>
  </g>;
  return <svg className="tibia-diagram" viewBox="95 0 355 550" role="img" aria-label="Front view of the left tibia and the selected fracture treatment step">
    <g fill="#e5d9ba" stroke="#8b7968" strokeWidth="1.8" strokeLinejoin="round">
      <polygon points={outline(sections.filter(s=>s.y>=cut.y))}/>
      <polygon transform={`translate(${dx} ${dy})`} points={outline(sections.filter(s=>s.y<=cut.y))}/>
    </g>
    {[0,1].map(i=><line key={i} x1={x(cut.left)+i*dx} x2={x(cut.right)+i*dx} y1={y(cut.y)+i*dy} y2={y(cut.y)+i*dy} stroke="#a73734" strokeWidth="3"/>)}
    {pose.nail>0&&<path d={path} fill="none" stroke="#587990" strokeWidth="10" strokeLinecap="round" pathLength="1" strokeDasharray={`${pose.nail} 1`}/>}
    {model.locks.map((lock,i)=>{
      const t=pose.locks[i];if(!t)return null;
      const width=x(lock.to.x)-x(lock.from.x), start=x(lock.from.x)-width*(1-t), yy=y(lock.from.y);
      return <g key={i} stroke="#30475f" strokeLinecap="round"><line x1={start} x2={start+width} y1={yy} y2={yy} strokeWidth="4"/><line x1={start} x2={start} y1={yy-3.5} y2={yy+3.5} strokeWidth="4"/></g>;
    })}
    {label('Fracture',x(cut.right),y(cut.y),330,y(cut.y)-18)}
    {pose.nail>.7&&label('Nail',x(model.nail[10].x),y(model.nail[10].y),330,y(model.nail[10].y)-38)}
    {pose.locks[0]>.8&&label('Locking screw',x(model.locks[0].to.x),y(model.locks[0].to.y),320,y(model.locks[0].to.y)-12)}
  </svg>;
}

import {useEffect,useRef,useState} from 'react';
import {ArrowLeft, Check, Link2, Play, RotateCcw} from 'lucide-react';
import AnatomyScene from '../scene';
import type {SceneState} from '../anatomy';
import {loadTibia, type TibiaModel} from './model';
import {STEPS} from './script';
import {TibiaDiagram} from './Diagram';
import './visit.css';

const skeleton:SceneState={explode:0,visible:['skeletal'],selected:[],isolate:false,view:'three-quarter',rotate:false,reset:0,case:null};
const url=new URL(window.location.href);
const firstStep=Math.max(0,STEPS.findIndex(s=>s.id===url.searchParams.get('step')));
const patient=url.searchParams.get('audience')==='patient';
const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function TibiaVisit() {
  const [model,setModel]=useState<TibiaModel|null>(null),[error,setError]=useState('');
  const [view,setView]=useState<'2d'|'3d'>(url.searchParams.get('view')==='2d'?'2d':'3d');
  const [step,setStep]=useState(firstStep),[time,setTime]=useState(firstStep),[playing,setPlaying]=useState(false),[wide,setWide]=useState(false);
  const [link,setLink]=useState(''),[copied,setCopied]=useState(false);
  const frame=useRef(0), poseTime=useRef(firstStep);
  const [resume,setResume]=useState<{to:number;sequence:boolean}|null>(null);
  const destination=useRef({to:3,sequence:true});
  const setPose=(n:number)=>{poseTime.current=n;setTime(n);};
  const stop=()=>{cancelAnimationFrame(frame.current);setPlaying(false);};
  useEffect(()=>{
    const abort=new AbortController();
    loadTibia(abort.signal).then(m=>{if(!abort.signal.aborted)setModel(m);}).catch(e=>{if(!abort.signal.aborted)setError(e.message);});
    return ()=>{abort.abort();cancelAnimationFrame(frame.current);};
  },[]);
  useEffect(()=>{
    const u=new URL(location.href);u.searchParams.set('step',STEPS[step].id);u.searchParams.set('view',view);
    history.replaceState(null,'',u);
    setLink('');setCopied(false);
  },[step,view]);
  function animate(to:number,sequence=false,continuing=false) {
    stop();
    setResume(null);destination.current={to,sequence};
    const from=sequence&&!continuing?0:poseTime.current;
    if(sequence&&!continuing){setPose(0);setStep(0);}else if(!sequence)setStep(to);
    if(!sequence && (reduced()||from===to)){setPose(to);return;}
    const start=performance.now(), duration=Math.max(.25,Math.abs(to-from))*(sequence?2250:950);
    setPlaying(true);
    const tick=(now:number)=>{
      const f=Math.min(1,(now-start)/duration), value=from+(to-from)*f;
      setPose(reduced()?Math.round(value):value);
      if(sequence)setStep(Math.min(to,Math.floor(value+.03)));
      if(f<1) frame.current=requestAnimationFrame(tick);
      else {setPose(to);setStep(to);setPlaying(false);}
    };
    frame.current=requestAnimationFrame(tick);
  }
  async function share() {
    const u=new URL(location.href);
    u.searchParams.set('audience','patient');u.searchParams.set('view',view);u.searchParams.set('step',STEPS[step].id);
    setLink(u.href);setCopied(false);
    try{
      if(navigator.share)await navigator.share({title:'Left tibia fracture',url:u.href});
      else if(navigator.clipboard){await navigator.clipboard.writeText(u.href);setCopied(true);}
    }catch{ /* The selectable link stays available if sharing was cancelled. */ }
  }
  return <main className="tibia-visit">
    <header className="tibia-heading"><div><a href="./" aria-label="Back to Human Atlas"><ArrowLeft size={15}/> Human Atlas</a><h1>Left tibia fracture</h1></div>
      <div className="tibia-toggle" role="group" aria-label="View">{(['2d','3d'] as const).map(v=><button key={v} aria-pressed={view===v} onClick={()=>{setError('');setView(v);}}>{v.toUpperCase()}</button>)}</div></header>
    <section className="tibia-view" aria-label="Fracture model">
      {model && (view==='2d' ? <TibiaDiagram model={model} time={time}/> :
        <AnatomyScene atlas={model.atlas} state={skeleton} fracture={{model,time,wide}} onSelect={()=>{}} onProgress={()=>{}} onError={message=>{setError(message);setView('2d');}}/>)}
      {!model&&<p role="status">{error||'Loading the atlas tibia…'}</p>}
      {error&&model&&<p className="tibia-fallback" role="status">{error}</p>}
      {model&&view==='3d'&&<button className="tibia-frame" aria-pressed={wide} onClick={()=>setWide(!wide)}>{wide?'Focus on fracture':'Whole skeleton'}</button>}
    </section>
    <section className="tibia-controls" aria-label="Fracture and treatment">
      <div className="tibia-steps" role="group" aria-label="Treatment steps">{STEPS.map((s,i)=><button key={s.id} aria-pressed={step===i} disabled={!model} onClick={()=>animate(i)}>{s.name}</button>)}</div>
      <p className="tibia-caption" aria-live={playing?'off':'polite'}>{STEPS[step].text}</p>
      <div className="tibia-actions"><button className="tibia-play" disabled={!model} onClick={()=>{if(playing){stop();setResume(destination.current);}else if(resume)animate(resume.to,resume.sequence,true);else animate(3,true);}}>{playing?'Pause':resume?'Resume':<>{step===3?<RotateCcw size={16}/>:<Play size={16}/>} {step===3?'Replay':'Play treatment'}</>}</button>
      {!patient&&<button onClick={share}><Link2 size={16}/>Patient link</button>}
      <a href={STEPS[step].claim.source.url} target="_blank" rel="noreferrer">{STEPS[step].claim.source.publisher}</a></div>
      {link&&<label className="tibia-link">{copied?<><Check size={15}/> Link copied</>:'Patient link'}<input aria-label="Patient link" readOnly value={link} onFocus={e=>e.target.select()}/></label>}
    </section>
  </main>;
}

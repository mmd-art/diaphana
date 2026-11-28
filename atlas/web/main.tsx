import {createRoot} from 'react-dom/client';
import {lazy,Suspense} from 'react';
import Home from '../app/page';
const TibiaVisit=lazy(()=>import('../app/tibia/Visit'));
import '../app/globals.css';
createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).get('case')==='tibial-shaft' ? <Suspense fallback={<p>Loading fracture case…</p>}><TibiaVisit/></Suspense> : <Home/>);

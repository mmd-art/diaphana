// Fixed sequence for the illustrated reference case. Each step carries its source (D-029).
const aaos = {publisher:'AAOS OrthoInfo',url:'https://www.orthoinfo.org/bodypart/kneelower-leg/tibia-shinbone-shaft-fractures/'};
const ao = {publisher:'AO Surgery Reference',url:'https://surgeryreference.aofoundation.org/orthopedic-trauma/adult-trauma/basic-technique/basic-principles-of-im-nailing'};
export const treatment = {
  id:'tibial-shaft-intramedullary-nail', partId:'left_tibia', review:{status:'unreviewed'},
  steps:[
    {id:'fracture',name:'Fracture',text:'The break crosses the shaft of the left shinbone.',
     claim:{source:aaos,quote:'going across the tibial shaft'}},
    {id:'aligned',name:'Alignment',text:'The two pieces are brought back into line.',
     claim:{source:ao,quote:'It is important to restore length, angulation, and rotation.'}},
    {id:'nail',name:'Nail',text:'A metal nail runs inside the bone and bridges the break.',
     claim:{source:aaos,quote:'The nail passes across the fracture'}},
    {id:'locked',name:'Locking screws',text:'Screws above and below the break hold the bone and nail together.',
     claim:{source:aaos,quote:'Screws are used to stabilize the nail at both ends'}},
  ],
} as const;
export const STEPS=treatment.steps;

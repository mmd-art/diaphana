import * as T from 'three';
import { crossing, fracturePose, type TibiaModel } from './model';

// Clip the atlas triangles at the fracture, preserving both halves from every orbit angle.
function fragment(model: TibiaModel, upper: boolean) {
  const positions: number[] = [], y = model.cut.y;
  for (const triangle of model.surface) {
    const polygon: T.Vector3[] = [];
    triangle.forEach((a,i)=>{
      const b = triangle[(i+1)%3], inside = (a.y>=y)===upper;
      if (inside) polygon.push(a);
      if (inside !== ((b.y>=y)===upper)) polygon.push(crossing(a,b,y));
    });
    for (let i=1;i+1<polygon.length;i++)
      for (const point of [polygon[0],polygon[i],polygon[i+1]]) positions.push(point.x,point.y,point.z);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.computeVertexNormals();
  return geometry;
}

export function fractureMeshes(model: TibiaModel) {
  const root = new T.Group(), distal = new T.Group(), proximal = new T.Group();
  root.name='tibial-shaft-fracture'; root.add(proximal,distal);
  const bone = new T.MeshStandardMaterial({color:0xdac5a0,roughness:.76,side:T.DoubleSide,transparent:true});
  const wound = new T.MeshStandardMaterial({color:0xb24237,emissive:0x541a13,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const metal = new T.MeshStandardMaterial({color:0x7793b3,metalness:.66,roughness:.27,emissive:0x162333,depthTest:false,depthWrite:false,transparent:true});
  const screwMetal = metal.clone(); screwMetal.color.setHex(0x374d65);
  const curve = new T.CatmullRomCurve3(model.nail);
  const line = model.cut.ring;
  const cap:number[]=[];
  line.forEach((p,i)=>{for(const v of [model.cut.center,p,line[(i+1)%line.length]])cap.push(v.x,v.y,v.z);});
  const cutFace = new T.BufferGeometry();
  cutFace.setAttribute('position',new T.Float32BufferAttribute(cap,3)); cutFace.computeVertexNormals();
  const seamMaterial = new T.MeshBasicMaterial({color:0xa42f2c});
  const seam = new T.TubeGeometry(new T.CatmullRomCurve3(line,true,'centripetal'),line.length*2,model.length*.0034,6,true);
  for(const [group,isUpper] of [[proximal,true],[distal,false]] as const) {
    group.add(new T.Mesh(fragment(model,isUpper),bone),new T.Mesh(cutFace,wound),new T.Mesh(seam,seamMaterial));
  }
  const implant = new T.TubeGeometry(curve,72,model.length*.012,14,false);
  const nail = new T.Mesh(implant,metal);
  nail.name='intramedullary-nail'; nail.renderOrder=7;root.add(nail);
  const up = new T.Vector3(0,1,0);
  const locks = model.locks.map(({from,to},i)=>{
    const axis=to.clone().sub(from), length=axis.length(), direction=axis.normalize();
    const holder=new T.Group();
    holder.name=i?'distal-lock':'proximal-lock';
    holder.quaternion.setFromUnitVectors(up,direction);
    const radius=model.length*.0058;
    const shaft=new T.Mesh(new T.CylinderGeometry(radius,radius*.86,length,10),screwMetal);
    shaft.position.y=length/2;
    const head=new T.Mesh(new T.CylinderGeometry(radius*1.7,radius*1.5,radius*1.7,6),screwMetal);
    shaft.renderOrder=head.renderOrder=9;holder.add(shaft,head);
    (i?distal:proximal).add(holder);
    return {holder,head,from,direction,length};
  });
  const update=(time:number)=>{
    const pose=fracturePose(time);
    distal.position.copy(model.displacement).multiplyScalar(pose.offset);
    bone.opacity=1-.48*pose.nail; bone.depthWrite=pose.nail===0;
    nail.visible=pose.nail>0;
    implant.setDrawRange(0,Math.round(72*pose.nail)*14*6);
    locks.forEach(({holder,head,from,direction,length},i)=>{
      const t=pose.locks[i];
      holder.visible=t>0;
      holder.position.copy(from).addScaledVector(direction,-length*(1-t));
      head.rotation.y=t*Math.PI*5;
    });
  };
  return {root,update,dispose(){
    const geometries=new Set<T.BufferGeometry>();
    root.traverse(o=>{if(o instanceof T.Mesh)geometries.add(o.geometry);});
    geometries.forEach(g=>g.dispose());
    for(const m of [bone,wound,metal,screwMetal,seamMaterial])m.dispose();
    root.removeFromParent();
  }};
}

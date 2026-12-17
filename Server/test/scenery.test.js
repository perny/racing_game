import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {standCover,woodland} from '../public/js/woodland.js';
import {isVillage} from '../public/js/meadow.js';
import {person} from '../public/js/people.js';

test('stand mask leaves villages and meadows clear, with graded edges',()=>{
  assert.equal(standCover(270,-160,()=>1),0);
  assert.equal(standCover(110,-310,()=>-1),0);
  const edge=standCover(110,-310,()=>0);
  assert.ok(edge>0&&edge<1);
  assert.equal(standCover(110,-310,()=>1),1);
});

test('woodland preserves planted positions and rail clearance as quality changes',()=>{
  let seed=7;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const scene=new T.Scene();
  const ridge=new T.PlaneGeometry(80,80,8,8).rotateX(-Math.PI/2).translate(1500,120,0);
  const quality=woodland(scene,[null,null,null],{value:0},rand,()=>1,
    (x,z)=>({d:Math.abs(x),y:2}),ridge);
  quality(3);
  assert.ok(scene.children.some(m=>m.name==='Foothill canopy'&&m.count>0));
  const tree=new T.Matrix4(),p=new T.Vector3();
  for(const mesh of scene.children){
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,tree);
      p.setFromMatrixPosition(tree);
      assert.ok(Math.abs(p.x)>=30&&!isVillage(p.x,p.z));
      assert.ok(Math.abs(p.y-(mesh.name==='Foothill canopy'?118.6:1.35))<1e-4);
    }
  }
  const full=scene.children.map(m=>m.instanceMatrix.array.slice());
  for(const level of [0,1,2,3]){
    quality(level);
    scene.children.forEach((mesh,i)=>{
      assert.equal(mesh.visible,mesh.count>0);
      assert.ok(mesh.count<=mesh.instanceMatrix.count);
      if(level===3)assert.deepEqual(mesh.instanceMatrix.array,full[i]);
    });
  }
});

test('pit crew and spectators have finite animated joints and release their pose bindings',()=>{
  const rig=[];
  let bound=false;
  function part(...args){
    assert.ok(args.filter(arg=>typeof arg==='number').every(Number.isFinite));
  }
  const kit={box:part,rod:part,ao:part,put(geo,mat,...args){
    if(geo)assert.ok(geo.attributes.position.array.every(Number.isFinite));
    part(...args);
  },bind(pivot,animate){
    bound=!!pivot;
    if(pivot)rig.push({pivot,animate});
  }};
  for(const [x,pose,dir] of [[-23,2,-1],[-15,1,1],[26,3,-1],[-23,0,1]]){
    person(kit,x,.09,12,pose===1?0xf7761b:0x315371,pose,dir);
    assert.equal(bound,false);
  }
  assert.equal(rig.length,6);
  for(const {pivot,animate} of rig){
    assert.ok(pivot.toArray().every(Number.isFinite));
    const angles=new T.Euler();
    for(const t of [0,18,240]){
      animate(t,angles);
      assert.ok(angles.toArray().slice(0,3).every(Number.isFinite));
    }
  }
});

export const surfaceVertex = `
attribute vec3 position, normal;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform mat3 normalMatrix;
varying vec3 vNormal;
void main() {
  vNormal=normalMatrix*normal;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
export const finishFragment = `
precision highp float;
varying vec3 vNormal;
uniform vec3 pigment;
void main(){
  vec3 n=normalize(vNormal);
  float key=max(dot(n,normalize(vec3(-.5,.78,.72))),0.);
  float edge=max(dot(n,normalize(vec3(.7,.54,-.52))),0.);
  float rim=pow(1.-abs(n.z),2.5);
  vec3 ambient=mix(vec3(.35,.45,.51),vec3(.56,.62,.66),.5+.5*n.y);
  vec3 diffuse=pigment*(ambient+vec3(.6,.48,.42)*key);
  vec3 light=diffuse+vec3(1.,.97,.9)*.105*pow(key,22.)+vec3(.5,.86,1.)*(.32*edge+.145*rim);
  gl_FragColor=vec4(light,1.);
}`
export const planeVertex = `
attribute vec3 position;
attribute vec2 uv;
uniform mat4 modelViewMatrix, projectionMatrix, modelMatrix;
varying vec2 vUv;
varying vec2 world;
void main(){
  vUv=uv;
  world=(modelMatrix*vec4(position,1.)).xy;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
export const planeFragment = `
precision highp float;
varying vec2 world,vUv;
uniform sampler2D photo;
uniform vec3 anchor,head,hip,neck;
uniform vec3 roots[4],bends[4],contacts[4];
uniform float paper,stepWidth;
vec2 onPlane(vec3 q){ return q.xy+vec2(.28,-.48)*q.z; }
float occlusion(vec3 a,vec3 b,float radius) {
 vec2 start=onPlane(a);
 vec2 dir=onPlane(b)-start;
 float t=clamp(dot(world-start,dir)/max(.000001,dot(dir,dir)),0.,1.);
 float blur=mix(a.z,b.z,t)*.38+.009;
 float d=distance(world,start+t*dir);
 return (1.-smoothstep(radius*.47,radius+blur,d))*(1.-blur*4.);
}
void main(){
 vec3 original=texture2D(photo,vUv).rgb;
 vec3 bg=vec3(.049,.066,.072);
 float centre=1.-smoothstep(.09,1.07,length((world-anchor.xy)*vec2(1.1,.92)));
 vec3 base=bg+mix(original*.53,vec3(.084,.132,.14),paper)*(.19+.74*centre);
 vec2 cell=abs(fract(world*6.)-.5);
 float grid=smoothstep(.5-stepWidth,.5,max(cell.x,cell.y));
 float joint=smoothstep(.456,.484,min(cell.x,cell.y));
 base+=(grid*.038+joint*.059)*vec3(.76,.94,1.)*(1.+paper*.18);
 float occ=max(occlusion(hip,neck,.097),occlusion(neck,head,.058));
 for(int i=0;i<4;i++){
   occ=max(occ,occlusion(roots[i],bends[i],i<2?.03:.047));
   occ=max(occ,occlusion(bends[i],contacts[i],i<2?.024:.03));
 }
 vec2 falloff=smoothstep(vec2(0.),vec2(.022),min(vUv,1.-vUv));
 gl_FragColor=vec4(mix(bg,base*(1.-occ*.76),falloff.x*falloff.y),1.);
}`

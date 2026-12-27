'use strict';

// Pipe the output into an HTML file and open it with a WebGL 1 browser.
const { effect } = require('../apps/id7_cockpit_plus/fullview_mask');
console.log(`<!doctype html><canvas width="1632" height="720"></canvas><pre></pre>
<script>
const gl = document.querySelector('canvas').getContext('webgl', {alpha:true, preserveDrawingBuffer:true});
const p = gl.createProgram();
function attach(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
}
window.onerror = m => document.querySelector('pre').textContent = 'FAIL ' + m;
attach(gl.VERTEX_SHADER, 'attribute vec2 pos; varying vec2 v_uv; void main(){v_uv=vec2(pos.x,-pos.y)*0.5+0.5;gl_Position=vec4(pos,0.,1.);}');
attach(gl.FRAGMENT_SHADER, ${JSON.stringify(effect.fs)});
gl.linkProgram(p);
if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
gl.useProgram(p);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
const a = gl.getAttribLocation(p,'pos');
gl.enableVertexAttribArray(a);
gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
gl.enable(gl.BLEND);
gl.blendFuncSeparate(${['blend_src','blend_dst','blend_src_alpha','blend_dst_alpha'].map(k=>'gl.'+effect[k].toUpperCase()).join(',')});
function sample(x,y) {
    const rgba = new Uint8Array(4);
    gl.readPixels(x,719-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    if (rgba[0] !== rgba[3]) throw Error('RGB/alpha mismatch');
    return rgba[3];
}
// A waiting host leaves every channel intact, including translucent pixels.
gl.clearColor(0.25,0.5,0.75,0.8);
gl.clear(gl.COLOR_BUFFER_BIT);
const before = new Uint8Array(4), after = new Uint8Array(4);
gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,before);
gl.uniform1f(gl.getUniformLocation(p,'u_feather'),0);
gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
for (const [x,y] of [[0,0],[816,360],[25,360]]) {
    gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,after);
    if (before.some((c,i) => after[i] !== c)) throw Error('inactive mask changed destination');
}
let last=256;
for(const f of [28,36,52,84,160]){
    gl.clearColor(1,0.5,0,1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(gl.getUniformLocation(p,'u_feather'),f);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    const edge=sample(25,360);
    if(sample(816,360)!==255 || sample(0,360) || sample(1631,360) ||
       sample(816,80) || sample(816,610) || sample(125,125) ||
       edge<=0 || edge>=last || edge!==sample(1606,360)) throw Error('contour at '+f);
    last=edge;
}
document.querySelector('pre').textContent='PASS FullView mask';
</script>`);

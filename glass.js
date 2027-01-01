/* =========================================================
   HZY · 玻璃拟态交互引擎  glass.js
   - 靠近放大（磁吸视差 + 玻璃高光跟随）
   - 长按 → 拖拽（丝滑 spring 跟手）
   - 通用按压受力反馈（ripple + 弹性缩放）
   - 可拖拽/缩放的 悬浮面板
   - Monaco 代码编辑器挂载（JS / Lua 高亮）
   纯原生，无依赖。挂在 <body> 末尾即可。
   ========================================================= */
(function () {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  const SPRING = 'cubic-bezier(.22,1.2,.36,1)';

  /* ============ 1. 注入全局样式 ============ */
  const css = `
  /* --- 玻璃胶囊基底 --- */
  .glass{position:relative;background:linear-gradient(135deg,rgba(255,255,255,.10),rgba(255,255,255,.03));
    backdrop-filter:blur(14px) saturate(1.3);-webkit-backdrop-filter:blur(14px) saturate(1.3);
    border:1px solid rgba(255,255,255,.14);box-shadow:0 8px 30px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.18);}
  /* --- 靠近放大 / 磁吸 --- */
  .magnetic{transition:transform .5s ${SPRING},box-shadow .5s ${SPRING},border-color .5s;will-change:transform;transform-style:preserve-3d;}
  .magnetic.hover-glow{box-shadow:0 14px 44px rgba(56,189,248,.28),inset 0 1px 0 rgba(255,255,255,.28);border-color:rgba(56,189,248,.4);}
  /* 玻璃高光跟随层 */
  .glare{position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:0;transition:opacity .4s;
    background:radial-gradient(220px circle at var(--mx,50%) var(--my,50%),rgba(255,255,255,.22),transparent 60%);mix-blend-mode:screen;}
  .magnetic.hover-glow .glare{opacity:1;}
  /* --- 按压受力 --- */
  .press{transition:transform .28s ${SPRING},box-shadow .28s;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent;}
  .press.pressing{transform:scale(.94);}
  .ripple{position:absolute;border-radius:50%;transform:scale(0);pointer-events:none;
    background:radial-gradient(circle,rgba(56,189,248,.5),transparent 70%);animation:ripple .7s linear;}
  @keyframes ripple{to{transform:scale(3.2);opacity:0;}}
  /* --- 长按拖拽 --- */
  .draggable{touch-action:none;cursor:grab;}
  .draggable.dragging{cursor:grabbing;z-index:9999;transition:none!important;
    transform:scale(1.06) rotateX(6deg);box-shadow:0 26px 60px rgba(0,0,0,.5),0 0 30px rgba(56,189,248,.35);}
  .drag-ghost{position:fixed;pointer-events:none;opacity:.9;z-index:9998;transition:none; border-radius:inherit;}
  /* 长按进度环 */
  .longpress-ring{position:fixed;width:46px;height:46px;margin:-23px 0 0 -23px;pointer-events:none;z-index:10000;border-radius:50%;
    background:conic-gradient(#38bdf8 var(--p,0%),rgba(255,255,255,.12) 0);-webkit-mask:radial-gradient(transparent 54%,#000 56%);mask:radial-gradient(transparent 54%,#000 56%);}
  /* --- 悬浮可拖拽面板 --- */
  .float-panel{position:fixed;z-index:8000;border-radius:22px;overflow:hidden;min-width:280px;
    transition:box-shadow .4s,transform .3s ${SPRING};}
  .float-panel .fp-head{display:flex;align-items:center;gap:8px;padding:10px 14px;cursor:grab;
    background:linear-gradient(90deg,rgba(56,189,248,.16),rgba(168,85,247,.12));border-bottom:1px solid rgba(255,255,255,.1);font-size:13px;}
  .float-panel .fp-head:active{cursor:grabbing;}
  .float-panel .fp-body{padding:12px 14px;max-height:60vh;overflow:auto;}
  .fp-dot{width:9px;height:9px;border-radius:50%;background:#38bdf8;box-shadow:0 0 10px #38bdf8;}
  .fp-close{margin-left:auto;cursor:pointer;opacity:.6;font-size:16px;line-height:1;padding:2px 6px;border-radius:8px;}
  .fp-close:hover{opacity:1;background:rgba(255,255,255,.1);}
  /* --- 光学玻璃：半透明层次 + 菲涅尔边缘反射 + 角部折射 --- */
  .glass, .card, .hd{
    position:relative; overflow:hidden;
    background:
      linear-gradient(135deg,rgba(255,255,255,.14) 0%,rgba(255,255,255,.03) 40%,rgba(255,255,255,0) 60%),
      linear-gradient(315deg,rgba(120,200,255,.08),rgba(255,255,255,0) 55%),
      var(--glass,rgba(255,255,255,.06));
    backdrop-filter:blur(18px) saturate(1.4) brightness(1.05);
    -webkit-backdrop-filter:blur(18px) saturate(1.4) brightness(1.05);
  }
  /* 菲涅尔边缘高光：内描边模拟玻璃厚度折射 */
  .glass::before, .card::before, .hd::before{
    content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:1;
    padding:1px;
    background:linear-gradient(135deg,rgba(255,255,255,.5),rgba(255,255,255,.05) 30%,rgba(255,255,255,0) 50%,rgba(120,220,255,.25));
    -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
    -webkit-mask-composite:xor;mask-composite:exclude;
    opacity:.7;transition:opacity .5s;
  }
  /* 角部光学反射：左上主高光 + 右下冷光，跟随磁吸 --mx/--my 微移 */
  .glass::after, .card::after, .hd::after{
    content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:1;
    background:
      radial-gradient(120px circle at calc(var(--mx,18%) ) calc(var(--my,12%) ),rgba(255,255,255,.28),transparent 60%),
      radial-gradient(90px circle at 88% 92%,rgba(56,225,255,.16),transparent 60%),
      radial-gradient(70px circle at 8% 95%,rgba(168,120,255,.12),transparent 60%);
    mix-blend-mode:screen;opacity:.8;transition:opacity .5s;
  }
  .magnetic.hover-glow::before{opacity:1;}
  .magnetic.hover-glow::after{opacity:1;}
  /* 玻璃内容层抬到反射层之上 */
  .glass>*:not(.glare):not(.ripple), .card>*, .hd>*{position:relative;z-index:2;}
  /* 顶部一条斜向扫光（玻璃表面反光条） */
  .glass .sheen, .card .sheen, .hd .sheen{
    content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;z-index:1;pointer-events:none;
    background:linear-gradient(105deg,transparent,rgba(255,255,255,.16),transparent);
    transform:skewX(-18deg);animation:sheen 7s var(--ease, ease) infinite;animation-delay:3s;
  }
  @keyframes sheen{0%{left:-60%;}22%{left:130%;}100%{left:130%;}}

  /* --- 代码编辑器容器 --- */
  #codeEditorHost{width:100%;height:100%;min-height:320px;border-radius:14px;overflow:hidden;border:1px solid rgba(255,255,255,.12);}
  .code-toolbar{display:flex;gap:6px;align-items:center;padding:8px 10px;flex-wrap:wrap;border-bottom:1px solid rgba(255,255,255,.1);}
  .code-tab{padding:5px 14px;border-radius:999px;font-size:12px;cursor:pointer;background:rgba(255,255,255,.06);
    border:1px solid rgba(255,255,255,.12);transition:all .3s ${SPRING};}
  .code-tab.active{background:linear-gradient(90deg,#38bdf8,#818cf8);color:#04121f;font-weight:600;border-color:transparent;box-shadow:0 4px 14px rgba(56,189,248,.4);}
  .code-btn{padding:5px 12px;border-radius:999px;font-size:12px;cursor:pointer;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);transition:all .25s;}
  .code-btn:active{transform:scale(.92);}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ============ 2. 按压受力 + 波纹 ============ */
  function bindPress(el){
    if(el._pressBound) return; el._pressBound = true;
    el.classList.add('press');
    const down = e=>{
      el.classList.add('pressing');
      if(e.touches&&e.touches[0]) el._t0={x:e.touches[0].clientX,y:e.touches[0].clientY};
    };
    const up = e=>{
      el.classList.remove('pressing');
      // 波纹
      const r=el.getBoundingClientRect();
      const x=(e.clientX||(e.changedTouches&&e.changedTouches[0].clientX)||r.left+r.width/2)-r.left;
      const y=(e.clientY||(e.changedTouches&&e.changedTouches[0].clientY)||r.top+r.height/2)-r.top;
      const s=document.createElement('span'); s.className='ripple';
      s.style.width=s.style.height=Math.max(r.width,r.height)+'px';
      s.style.left=(x-r.width/2)+'px'; s.style.top=(y-r.height/2)+'px';
      el.appendChild(s); setTimeout(()=>s.remove(),700);
    };
    const leave=()=>el.classList.remove('pressing');
    el.addEventListener('pointerdown',down,{passive:true});
    el.addEventListener('pointerup',up,{passive:true});
    el.addEventListener('pointerleave',leave,{passive:true});
    el.addEventListener('pointercancel',leave,{passive:true});
  }

  /* ============ 3. 靠近放大 / 磁吸视差 ============ */
  function bindMagnetic(el){
    if(el._magBound || reduceMotion) return; el._magBound = true;
    el.classList.add('magnetic');
    const glare=document.createElement('span'); glare.className='glare'; el.appendChild(glare);
    const strength = parseFloat(el.dataset.mag||'10'); // 最大位移px
    const scale = parseFloat(el.dataset.magScale||'1.03');
    el.addEventListener('mousemove',e=>{
      const r=el.getBoundingClientRect();
      const px=(e.clientX-r.left)/r.width, py=(e.clientY-r.top)/r.height;
      const dx=(px-.5)*2, dy=(py-.5)*2;
      el.style.transform=`translate(${dx*strength}px,${dy*strength}px) scale(${scale}) rotateX(${-dy*4}deg) rotateY(${dx*4}deg)`;
      glare.style.setProperty('--mx',px*100+'%'); glare.style.setProperty('--my',py*100+'%');
      el.style.setProperty('--mx',px*100+'%'); el.style.setProperty('--my',py*100+'%');
      el.classList.add('hover-glow');
    });
    el.addEventListener('mouseleave',()=>{
      el.style.transform='translate(0,0) scale(1) rotateX(0) rotateY(0)';
      el.style.setProperty('--mx','18%'); el.style.setProperty('--my','12%');
      el.classList.remove('hover-glow');
    });
  }

  /* ============ 4. 长按 → 拖拽 ============ */
  const LONG_MS = 420;
  function bindDrag(el, opts={}){
    if(el._dragBound) return; el._dragBound=true;
    el.classList.add('draggable');
    let timer=null, dragging=false, startX,startY, offX,offY, ghost=null, ring=null, cur={x:0,y:0};
    const onDown=e=>{
      if(e.button===2) return;
      const t=e.touches?e.touches[0]:e;
      startX=t.clientX; startY=t.clientY;
      const r=el.getBoundingClientRect(); offX=t.clientX-r.left; offY=t.clientY-r.top;
      cur={x:r.left,y:r.top};
      if(navigator.vibrate) navigator.vibrate(8);
      timer=setTimeout(()=>startDrag(t), LONG_MS);
    };
    const startDrag=t=>{
      dragging=true; timer=null;
      el.classList.add('dragging');
      if(navigator.vibrate) navigator.vibrate([10,6,14]);
      ghost=el.cloneNode(true); ghost.className=el.className+' drag-ghost';
      ghost.style.width=el.offsetWidth+'px'; ghost.style.height=el.offsetHeight+'px';
      document.body.appendChild(ghost);
      moveGhost(t.clientX,t.clientY);
    };
    const moveGhost=(cx,cy)=>{ if(ghost){ghost.style.left=(cx-offX)+'px';ghost.style.top=(cy-offY)+'px';} };
    const onMove=e=>{
      const t=e.touches?e.touches[0]:e;
      if(timer){
        const dist=Math.hypot(t.clientX-startX,t.clientY-startY);
        if(dist>8){clearTimeout(timer);timer=null;ringOff();}
        else ringOn(t.clientX,t.clientY,(Date.now()-(t._ts||Date.now())));
      }
      if(dragging){
        e.preventDefault();
        cur={x:t.clientX-offX,y:t.clientY-offY};
        moveGhost(t.clientX,t.clientY);
      }
    };
    const ringOn=(x,y)=>{
      if(!ring){ring=document.createElement('div');ring.className='longpress-ring';document.body.appendChild(ring);}
      ring.style.left=x+'px'; ring.style.top=y+'px';
      const a=performance.now();
      const tick=()=>{ if(!timer&&!dragging)return; const p=Math.min(1,(performance.now()-a)/LONG_MS);
        if(ring)ring.style.setProperty('--p',(p*360)+'deg'); if(p<1&&timer)requestAnimationFrame(tick); };
      tick();
    };
    const ringOff=()=>{ if(ring){ring.remove();ring=null;} };
    const onUp=e=>{
      clearTimeout(timer); timer=null; ringOff();
      if(dragging){
        dragging=false; el.classList.remove('dragging');
        if(ghost){
          // 落位动画：ghost 飞到最终位置，再移除
          ghost.style.transition='all .34s '+SPRING;
          ghost.style.left=cur.x+'px'; ghost.style.top=cur.y+'px';
          const g=ghost; setTimeout(()=>g.remove(),340); ghost=null;
        }
        if(opts.onDrop) opts.onDrop(cur.x,cur.y);
      }
    };
    el.addEventListener('mousedown',onDown);
    el.addEventListener('touchstart',onDown,{passive:true});
    document.addEventListener('mousemove',onMove);
    document.addEventListener('touchmove',onMove,{passive:false});
    document.addEventListener('mouseup',onUp);
    document.addEventListener('touchend',onUp);
  }

  /* ============ 5. 悬浮可拖拽面板（标题栏拖动） ============ */
  function makeFloatPanel(panel, handle){
    const head=handle||panel.querySelector('.fp-head')||panel;
    let dragging=false,sx,sy,ox,oy;
    const r=panel.getBoundingClientRect();
    panel.style.left=r.left+'px'; panel.style.top=r.top+'px'; panel.style.position='fixed';
    const down=e=>{ if(e.target.classList.contains('fp-close'))return;
      const t=e.touches?e.touches[0]:e; dragging=true; sx=t.clientX;sy=t.clientY;
      ox=panel.offsetLeft;oy=panel.offsetTop; panel.style.transform='none';
      if(navigator.vibrate)navigator.vibrate(6); };
    const move=e=>{ if(!dragging)return; const t=e.touches?e.touches[0]:e;
      panel.style.left=Math.max(0,Math.min(innerWidth-panel.offsetWidth, ox+t.clientX-sx))+'px';
      panel.style.top =Math.max(0,Math.min(innerHeight-40, oy+t.clientY-sy))+'px'; };
    const up=()=>dragging=false;
    head.addEventListener('mousedown',down); head.addEventListener('touchstart',down,{passive:true});
    document.addEventListener('mousemove',move); document.addEventListener('touchmove',move,{passive:false});
    document.addEventListener('mouseup',up); document.addEventListener('touchend',up);
    return { close(){panel.style.display='none';} };
  }

  /* ============ 6. Monaco 代码编辑器（JS/Lua） ============ */
  const MONACO_CDN='https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs';
  let monacoLoading=false, monacoReady=false;
  function loadMonaco(cb){
    if(window.monaco){monacoReady=true;return cb&&cb();}
    if(monacoLoading){return window.addEventListener('monaco:ready',()=>cb&&cb());}
    monacoLoading=true;
    const ls=document.createElement('script'); ls.src=MONACO_CDN+'/loader.js';
    ls.onload=()=>{
      require.config({paths:{vs:MONACO_CDN}});
      require(['vs/editor/editor.main'],()=>{monacoReady=true;window.dispatchEvent(new Event('monaco:ready'));cb&&cb();});
    };
    document.head.appendChild(ls);
  }
  const SAMPLES={
    js:`// HZY 脚本 · JavaScript 示例\nasync function checkStatus(id){\n  const res = await fetch('/api/status?id='+id);\n  const data = await res.json();\n  console.log('剩余:', data.remain);\n  return data;\n}\ncheckStatus('脚本2456');`,
    lua:`-- HZY 脚本 · Lua 示例\nlocal function eatPill(count)\n  for i = 1, count do\n    tap(640, 360)      -- 一键吃丹\n    sleep(500)\n  end\nend\n\nwhile true do\n  eatPill(10)\n  sleep(60000)\nend`
  };
  function openCodeEditor(lang){
    let panel=document.getElementById('codePanel');
    if(!panel){
      panel=document.createElement('div'); panel.id='codePanel'; panel.className='float-panel glass';
      panel.innerHTML=`
        <div class="fp-head"><span class="fp-dot"></span><b>代码编辑器</b>
          <span class="fp-close" title="关闭">✕</span></div>
        <div class="fp-body" style="padding:10px;">
          <div class="code-toolbar">
            <span class="code-tab active" data-lang="js">JS</span>
            <span class="code-tab" data-lang="lua">Lua</span>
            <span style="flex:1"></span>
            <span class="code-btn" data-act="format">格式化</span>
            <span class="code-btn" data-act="copy">复制</span>
          </div>
          <div id="codeEditorHost"><div style="padding:20px;opacity:.6;font-size:13px;">加载编辑器中…</div></div>
        </div>`;
      document.body.appendChild(panel);
      makeFloatPanel(panel);
      panel.querySelector('.fp-close').onclick=()=>panel.style.display='none';
      // 初始位置：右下
      panel.style.left=Math.max(10,innerWidth-460)+'px'; panel.style.top='80px'; panel.style.width='440px';
      let editor=null, curLang='js';
      panel._api={
        setLang(l){
          curLang=l;
          panel.querySelectorAll('.code-tab').forEach(t=>t.classList.toggle('active',t.dataset.lang===l));
          if(editor){ monaco.editor.setModelLanguage(editor.getModel(), l==='lua'?'lua':'javascript'); editor.setValue(SAMPLES[l]); }
        }
      };
      panel.querySelectorAll('.code-tab').forEach(t=>t.onclick=()=>panel._api.setLang(t.dataset.lang));
      panel.querySelector('[data-act=copy]').onclick=()=>{ if(editor){navigator.clipboard.writeText(editor.getValue());toast&&toast('已复制代码');} };
      panel.querySelector('[data-act=format]').onclick=()=>{ if(editor)editor.getAction('editor.action.formatDocument').run(); };
      loadMonaco(()=>{
        host.innerHTML='';
        editor=monaco.editor.create(host,{
          value:SAMPLES[curLang], language:curLang==='lua'?'lua':'javascript',
          theme:'vs-dark', fontSize:13, minimap:{enabled:false},
          roundedSelection:true, smoothScrolling:true, cursorSmoothCaretAnimation:'on',
          scrollbar:{verticalScrollbarSize:6,horizontalScrollbarSize:6}, padding:{top:10}
        });
        panel._editor=editor;
      });
    }
    panel.style.display='block';
    if(lang&&panel._api) panel._api.setLang(lang);
  }

  /* ============ 7. toast 轻提示 ============ */
  function toast(msg){
    let t=document.getElementById('glassToast');
    if(!t){t=document.createElement('div');t.id='glassToast';
      t.style.cssText='position:fixed;left:50%;bottom:90px;transform:translateX(-50%) translateY(20px);opacity:0;\
        padding:9px 20px;border-radius:999px;background:rgba(10,20,30,.82);backdrop-filter:blur(10px);\
        border:1px solid rgba(56,189,248,.3);color:#e6f6ff;font-size:13px;z-index:10001;transition:all .4s '+SPRING+';pointer-events:none;box-shadow:0 8px 30px rgba(0,0,0,.4);';
      document.body.appendChild(t);}
    t.textContent=msg; requestAnimationFrame(()=>{t.style.opacity='1';t.style.transform='translateX(-50%) translateY(0)';});
    clearTimeout(t._t); t._t=setTimeout(()=>{t.style.opacity='0';t.style.transform='translateX(-50%) translateY(20px)';},1800);
  }

  /* ============ 8. 自动绑定 ============ */
  function autobind(root){
    root.querySelectorAll('[data-press]').forEach(bindPress);
    root.querySelectorAll('[data-mag]').forEach(bindMagnetic);
    root.querySelectorAll('[data-drag]').forEach(el=>bindDrag(el,{}));
    // 给玻璃卡片注入表面扫光层 + 默认轻微磁吸（驱动角部反射跟随）
    root.querySelectorAll('.card,.hd').forEach(el=>{
      if(!el.querySelector(':scope>.sheen')){ const s=document.createElement('span'); s.className='sheen'; el.prepend(s); }
      if(!el.hasAttribute('data-mag') && !el._magBound && !reduceMotion){
        el.setAttribute('data-mag','4'); el.setAttribute('data-mag-scale','1.012'); bindMagnetic(el);
      }
    });
  }
  document.addEventListener('DOMContentLoaded',()=>autobind(document));

  /* 对外 API */
  window.GLASS={
    bindPress,bindMagnetic,bindDrag,makeFloatPanel,openCodeEditor,toast,autobind,
    refresh(root){autobind(root||document);}
  };
})();

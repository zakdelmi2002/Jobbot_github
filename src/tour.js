// Static client code. Serializing a bundled function leaks Wrangler helpers into the browser.
const markup=`<style>
    #jobbot-tour{position:fixed;inset:0;z-index:9999;isolation:isolate;overscroll-behavior:contain;overflow:hidden}
    #jobbot-tour .spot{position:absolute;pointer-events:none;border-radius:13px;box-shadow:0 0 0 3px #85c5ff,0 0 0 300vmax #030611d9}
    #jobbot-tour .guide{position:absolute;width:min(332px,calc(100% - 24px));background:#172330;color:#f5f9ff;border:1px solid #5482ac;border-radius:18px;padding:16px;box-sizing:border-box;outline:none;box-shadow:0 8px 40px #0006}
    #jobbot-tour .guide:before{content:'';position:absolute;left:var(--tip);width:13px;height:13px;transform:rotate(45deg);background:#172330}
    #jobbot-tour [data-side=above]:before{bottom:-7px;border-right:1px solid #5482ac;border-bottom:1px solid #5482ac}
    #jobbot-tour [data-side=below]:before{top:-7px;border-left:1px solid #5482ac;border-top:1px solid #5482ac}
    #jobbot-tour [data-side=center]:before{display:none}
    #jobbot-tour h2{font-size:19px;margin:6px 0}#jobbot-tour p{font-size:15px;line-height:1.45;margin:6px 0 14px;max-height:30vh;overflow:auto}
    #jobbot-tour footer{display:flex;gap:8px}#jobbot-tour button{min-height:44px;flex:1;background:#263b50;border:0;border-radius:10px;color:#f4f9ff;font:inherit;font-weight:600;cursor:pointer}
    #jobbot-tour button:focus-visible{outline:3px solid #a2dbff}
    #jobbot-tour .next{background:#1961b9}#jobbot-tour .skip{background:none;color:#c7ddf5;width:100%;margin-top:3px}
    #jobbot-tour small{color:#a6d5ff}
  </style><div class="spot"></div><section class="guide" role="dialog" aria-modal="true" aria-labelledby="guide-title" aria-describedby="guide-copy" tabindex="-1">
    <div aria-live="polite" aria-atomic="true"><small></small><h2 id="guide-title"></h2><p id="guide-copy"></p></div>
    <footer><button class="prev">Précédent</button><button class="next">Suivant</button></footer>
    <button class="skip">Passer la visite</button></section>`;
export const TOUR_SCRIPT=String.raw`(function startTour() {
  if (document.getElementById('jobbot-tour')) return;
  const domains=document.querySelector('nav.domains');
  if(domains) domains.dataset.tour='domains';
  const definitions = [
    ['', 'Bienvenue sur JobBot', 'JobBot cherche des offres pour toi, prépare ton CV et ta lettre, puis Muse te demande ton accord pour chaque candidature. Voici l’appli en 1 minute.', 'center'],
    ['domains','Tes domaines','Chaque domaine d’emploi a sa propre page. Touche un domaine pour voir seulement ses candidatures.', 'below'],
    ['google','Ton compte Google','Une seule chose à faire : autoriser JobBot à utiliser ton Google. Ensuite, tout est automatique.', 'below'],
    ['todo','Pour toi','Cette carte résume ce qui t’attend, comme les questions de Muse, les demandes d’approbation et les envois manuels.', 'below'],
    ['manual','Envois manuels','Certaines candidatures demandent ton intervention. Ouvre cette ligne pour voir ce qu’il reste à faire.', 'above'],
    ['today','Aujourd’hui','Retrouve les entrevues à venir et celles effectuées pendant la période de postulation, les envois du jour et les offres reçues.', 'below'],
    ['besoin','À faire','Ouvre cet onglet pour répondre à Muse, approuver une action ou retrouver tes envois manuels.', 'above'],
    ['analyses','Analyses','Compare tes résultats d’une période de postulation à l’autre pour voir ce qui fonctionne.', 'above'],
    ['amis','Amis','Choisis ce que chaque ami peut voir dans chaque domaine. Au départ, tu ne partages rien.', 'below'],
    ['messages','Messagerie','Demande à Muse d’ajuster le nombre de candidatures, de personnaliser l’interface ou d’adapter le fonctionnement de JobBot.', 'below'],
    ['notifications','Notifications','La cloche regroupe les réponses des employeurs, les rappels d’entrevue et les alertes de JobBot.', 'below'],
    ['reglages','Réglages','Découvre comment JobBot et Muse travaillent. Choisis les pays, les horaires, le nombre de candidatures par jour et la part de Muse réservée à JobBot.', 'above']
  ];
  // A first visit can start from a link to another tab.
  if (!document.querySelector('[data-tour="todo"]')) {
    definitions.splice(1,0,['principal','Accueil','Retrouve le bilan du jour et la carte « Pour toi » avec les questions de Muse et les envois manuels.', 'above']);
  }
  const targetFor = id => {
    const items = [...document.querySelectorAll('[data-tour="'+id+'"]')];
    return items.find(el=>el.getClientRects().length) || (!document.body.clientWidth && items[0]);
  };
  const steps = definitions.filter(([id])=>!id || targetFor(id));
  const oldFocus=document.activeElement, oldY=window.scrollY;
  const root=document.createElement('div');
  root.id='jobbot-tour';
  root.innerHTML=${JSON.stringify(markup)};

  document.body.append(root);
  const find=s=>root.querySelector(s);
  const box=find('.guide'), spot=find('.spot'), next=find('.next'), prev=find('.prev');
  const layout=document.querySelector('.layout');
  if(layout) layout.inert=true;
  let index=0, closed=false;
  function position() {
    const [id,,,preferred]=steps[index];
    const target=id && targetFor(id);
    let r=target && target.getBoundingClientRect();
    box.style.maxHeight='none';
    const w=innerWidth,h=innerHeight,bw=box.offsetWidth,bh=box.offsetHeight;
    if(r && r.top<bh+26 && h-r.bottom<bh+26 && !target.closest('.bnav,.side,.topbar') && r.top>88) {
      window.scrollBy?.({top:r.top-80,behavior:'instant'});
      r=target.getBoundingClientRect();
    }
    // Pad the short heading without including the actions below it.
    if(id==='todo' && r) r={left:r.left-7,top:r.top-5,width:r.width+14,height:r.height+10,bottom:r.bottom+5};
    const clamp=(value,min,max)=>Math.max(min,Math.min(value,max));
    const center=r?r.left+r.width/2:w/2;
    const left=clamp(center-bw/2,12,w-bw-12);
    let top=(h-bh)/2,side='center',maxHeight=h-16;
    spot.hidden=!r;
    root.style.background=r?'transparent':'#030611ca';
    if(r) {
      Object.assign(spot.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
      const above=r.top-16-bh,below=r.bottom+16;
      side=(preferred==='above' && above>=10) || (below+bh>h-10 && (above>=10 || r.top>h-r.bottom))?'above':'below';
      maxHeight=Math.max(128,(side==='above'?r.top:h-r.bottom)-24);
      top=side==='above'?above:below;
    }
    box.dataset.side=side;
    box.style.setProperty('--tip',clamp(center-left-6,15,bw-28)+'px');
    Object.assign(box.style,{left:left+'px',top:clamp(top,8,h-Math.min(bh,maxHeight)-8)+'px',maxHeight:maxHeight+'px',overflowY:bh>maxHeight?'auto':'visible'});
  }
  function show() {
    const [id,title,copy]=steps[index];
    find('small').textContent=(index+1)+' / '+steps.length;
    find('h2').textContent=title;find('p').textContent=copy;
    prev.hidden=index===0;next.textContent=index===steps.length-1?'Terminer':'Suivant';
    const el=id && targetFor(id);
    if(el && !el.closest('.bnav,.side,.topbar')) el.scrollIntoView?.({block:'center',behavior:'instant'});
    box.scrollTop=0;find("p").scrollTop=0;position();box.focus({preventScroll:true});
  }
  async function finish() {
    if(closed) return;
    closed=true;
    window.removeEventListener('resize',position);
    window.removeEventListener('scroll',position,true);
    document.removeEventListener('keydown',key,true);
    root.remove();
    if(layout) layout.inert=false;
    if(window.scrollY!==oldY) window.scrollTo(0,oldY);
    oldFocus?.focus?.({preventScroll:true});
    const url=new URL(location.href);
    if(url.searchParams.has('tour')) {url.searchParams.delete('tour');history.replaceState(null,'',url);}
    try {
      const r=await fetch('/api/settings',{method:'POST',credentials:'same-origin',redirect:'error',keepalive:true,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({tour_done_at:Math.floor(Date.now()/1000)})});
      if(!r.ok) throw Error();
    } catch {
      const notice=document.createElement('p');
      notice.setAttribute('role','status');notice.textContent='La visite est fermée. Elle pourrait revenir si la connexion ne se rétablit pas.';
      document.querySelector('main')?.prepend(notice);
    }
  }
  function key(e) {
    if(e.key==='Escape') finish();
    else if(e.key==='ArrowRight') next.click();
    else if(e.key==='ArrowLeft' && index) prev.click();
    else if(e.key==='Tab') {
      const buttons=[...root.querySelectorAll('button:not([hidden])')];
      const i=buttons.indexOf(document.activeElement);
      buttons[i<0?(e.shiftKey?buttons.length-1:0):(i+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus();
    } else return;
    e.preventDefault();e.stopPropagation();
  }
  next.onclick=()=>{if(index===steps.length-1) finish();else {index++;show();}};
  prev.onclick=()=>{if(index){index--;show();}};
  find('.skip').onclick=finish;
  document.addEventListener('keydown',key,true);
  window.addEventListener('resize',position);
  window.addEventListener('scroll',position,true);
  show();
})();`;

export const friendView=()=>`<div id="friends">
<h2>Amis</h2>
<p>Tes amis voient seulement ce que tu choisis ici, domaine par domaine. Rien n’est partagé par défaut.</p>
<div class="card"><div class="bd">
<details class="connect"><summary>Inviter un ami</summary>
<form data-action="invite"><label>Nom de ton ami<input name="name" required maxlength="50" autocomplete="off"></label>
<button class="btn">Créer un lien</button></form>
<div id="invitation" hidden><label>Lien à copier<input readonly></label><button type="button" class="btn ghost">Copier</button>
<p>Colle ce lien dans un message privé. Ton ami dispose de 7 jours pour l’utiliser une seule fois dans JobBot.</p></div></details>
<details class="connect"><summary>Ajouter un ami</summary>
<form data-action="add"><label>Colle le lien reçu<input type="url" name="link" required autocomplete="off"></label>
<label>Nom à afficher<input name="name" maxlength="50" required></label><button class="btn">Ajouter</button></form></details>
</div></div>
<p role="status" id="friends-note"></p><h3>Mes amis</h3><div id="friend-list">Chargement…</div></div>`;

export const friendsCSS=`
#friends{max-width:720px;margin:auto;overflow-wrap:anywhere}
#friends p{line-height:1.5;color:var(--dim)}
#friends summary{cursor:pointer;min-height:48px;display:flex;align-items:center;justify-content:space-between;font-weight:600}
#friends summary::after{content:'+';color:var(--accent);font-size:20px}
#friends details[open]>summary::after{content:'−'}
#friends details+details,#friends .domain{border-top:1px solid var(--line)}
#friends label{display:block;margin:10px 0}
#friends input,#friends select{display:block;width:100%;min-width:0;margin-top:6px;border:1px solid var(--line);color:var(--text);background:var(--panel2);border-radius:10px;padding:10px;min-height:46px;font-size:16px;color-scheme:dark}
#friends .stats{display:flex;gap:10px;flex-wrap:wrap;color:var(--dim);margin-bottom:14px}
#friends .stats b{color:var(--text);display:block;font-size:20px}
#friends .danger{margin-top:10px}
#friends .notice{color:#ffcb86}
`;
export const friendsScript=String.raw`(async()=>{
  const root=document.getElementById('friends');
  const list=document.getElementById('friend-list'),note=document.getElementById('friends-note');
  const el=(parent,tag,text,cls)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!=null)node.textContent=text;
    parent.append(node);return node;
  };
  async function send(action,body){
    const r=await post('/api/friends/'+action,body);
    if(!r.ok)throw Error();
    return r.json();
  }
  function card(friend,tracks){
    const box=el(el(list,'div',null,'card'),'div',null,'bd');
    el(box,'h3',friend.name);
    if(!friend.data)el(box,'p','Pas de nouvelles de ton ami pour l’instant.');
    else if(!friend.data.length)el(box,'p','Aucun domaine partagé pour le moment.');
    else for(const d of friend.data){
      const block=el(box,'div',null,'domain');el(block,'h4',d.track);
      const stats=el(block,'div',null,'stats');
      for(const [label,count] of [['Envoyées',d.sent],['Réponses',d.answers],['Entrevues',d.interviews]]){
        const stat=el(stats,'span');el(stat,'b',count);stat.append(label);
      }
      if(d.companies?.length){
        const details=el(block,'details');el(details,'summary','Entreprises · 50 dernières candidatures au maximum');
        for(const c of d.companies)el(details,'p',[c.company,c.title,c.status].join(' · '));
      }
    }
    const shares=el(box,'details');el(shares,'summary','Mes partages avec '+friend.name);
    el(shares,'p','Période en cours. Avec les entreprises, ton ami voit aussi le poste et le statut.');
    if(!tracks.length)el(shares,'p','Ajoute un domaine de recherche pour commencer.');
    for(const track of tracks){
      const label=el(shares,'label',track),select=el(label,'select');
      for(const [v,t] of [['none','Rien'],['counts','Chiffres seulement'],['companies','Chiffres + entreprises']])el(select,'option',t).value=v;
      select.value=friend.levels.find(x=>x.track===track)?.level||'none';
      let previous=select.value;
      const status=el(shares,'span');status.setAttribute('role','status');
      select.onchange=async()=>{
        select.disabled=true;
        try{
          const r=await send('level',{id:friend.id,track,level:select.value});
          previous=select.value;
          status.textContent=r.notified?'Enregistré.':'Enregistré. Les anciens chiffres peuvent rester visibles 15 minutes chez ton ami.';
        }catch{select.value=previous;status.textContent='Échec. Réessaie.';}
        finally{select.disabled=false;}
      };
    }
    const button=el(box,'button','Retirer cet ami','btn danger');
    button.onclick=async()=>{
      if(!confirm('Couper les deux partages avec '+friend.name+' ?'))return;
      button.disabled=true;
      try{
        const result=await send('remove',{id:friend.id});
        box.parentElement.remove();
        note.textContent=result.notified?'Ami retiré.':'Accès coupé ici. Ton ami est hors ligne. JobBot réessaiera à la prochaine ouverture.';
        if(!list.children.length)list.textContent='Aucun ami ajouté.';
      }catch{button.disabled=false;el(box,'p','Retrait impossible. Réessaie.','notice');}
    };
  }
  async function load(){
    const r=await api('/api/friends');
    if(!r.ok)throw Error();
    const data=await r.json();
    list.replaceChildren();
    if(!data.friends.length)list.textContent='Aucun ami ajouté.';
    for(const f of data.friends)card(f,data.tracks);
  }
  const invite=document.getElementById('invitation'),field=invite.querySelector('input');
  invite.querySelector('button').onclick=async()=>{
    try{await navigator.clipboard.writeText(field.value);note.textContent='Lien copié.';}
    catch{field.select();note.textContent='Copie le lien sélectionné.';}
  };
  for(const form of root.querySelectorAll('form'))form.onsubmit=async e=>{
    e.preventDefault();
    const button=form.querySelector('button');button.disabled=true;note.textContent='';
    try{
      const r=await send(form.dataset.action,Object.fromEntries(new FormData(form)));
      form.reset();
      if(r.link){field.value=r.link;invite.hidden=false;}
      else{form.closest('details').open=false;note.textContent='Ami ajouté.';await load();}
    }catch{note.textContent='Impossible de continuer. Vérifie le lien, sa date et ta connexion.';}
    finally{button.disabled=false;}
  };
  try{await load();}catch{list.textContent='Les partages sont indisponibles. Vérifie la configuration avec Muse.';}
})();`;

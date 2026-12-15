import {profileFields,summary} from './preferences.js';
export function locationForm(country,s,esc){
  const x=s.locations?.find(v=>v.country===country);
  const field=(name,label,value,max)=>`<label>${label}<input type="number" name="${name}" min="0" max="${max}" value="${value??''}"></label>`;
  return `<details class="area-edit"><summary><span>${x?esc(summary(x)):'Lieu à préciser'}</span> · Modifier</summary>
  <form data-zone="${esc(country)}">
    <label>Zone<select name="scope">${Object.entries({any:'Tout le pays',major_metros:'Grandes villes',cities:'Villes choisies'}).map(([k,label])=>
     `<option value="${k}" ${x?.scope===k?'selected':''}>${label}</option>`).join('')}</select></label>
    <label>Villes séparées par des virgules<input name="cities" value="${esc(x?.cities.join(', ')||'')}"></label>
    <label><input type="checkbox" name="periphery" ${x?.periphery_ok?'checked':''}> Inclure la périphérie</label>
    ${field('radius','Rayon en km, facultatif',x?.radius_km,2000)}
    ${field('population','Population minimale des grandes villes',x?.min_population??700000,100000000)}
    <label><input type="checkbox" name="remote" ${x?.remote_ok?'checked':''}> Télétravail accepté</label>
    <button class="btn">Enregistrer</button><span role="status"></span>
  </form></details>`;
}
export function policyForm(s,esc){
  return `<div class="field"><b>Profil de recherche</b>
    ${Object.entries(profileFields).map(([k,name])=>`<p class="s">${name} · ${esc(s.search_profile?.[k]||'À préciser avec Muse')}</p>`).join('')}
    <form id="rules-form" class="area-edit">
    <label>Postes en file au maximum<input type="number" name="queue" min="1" max="30" required value="${s.queue_limit??30}"></label>
    <label>Essais techniques<input type="number" name="tries" min="1" max="10" required value="${s.retry_policy?.attempts??3}"></label>
    <label>Sur combien de jours<input type="number" name="days" min="1" max="30" required value="${s.retry_policy?.days??2}"></label>
    <label>Relance après combien de jours<input type="number" name="delay" min="1" max="365" placeholder="À préciser" value="${s.followup_days??''}"></label>
    <button class="btn">Enregistrer</button><span role="status"></span></form>
    <p class="s">Seuls les échecs techniques comptent. Muse vérifie la réception et l’autorisation avant tout nouvel essai.</p></div>`;
}
export const preferenceScript=`
for(const form of document.querySelectorAll('form[data-zone],#rules-form'))form.onsubmit=async e=>{
 e.preventDefault();
 const fd=new FormData(form),out=form.querySelector('[role=status]');
 const country=form.dataset.zone;
 out.textContent='Enregistrement…';
 try{
   let patch;
   if(country){
     const cities=fd.get('cities').split(',').map(x=>x.trim()).filter(Boolean);
     if(fd.get('scope')==='cities'&&!cities.length){out.textContent='Indique au moins une ville.';return;}
     patch={location:{country,cities,scope:fd.get('scope'),periphery_ok:fd.has('periphery'),
       radius_km:fd.get('radius')===''?null:+fd.get('radius'),min_population:+fd.get('population')||700000,remote_ok:fd.has('remote')}};
   }else patch={queue_limit:+fd.get('queue'),retry_policy:{attempts:+fd.get('tries'),days:+fd.get('days')},
       followup_days:fd.get('delay')===''?null:+fd.get('delay')};
   const r=await post('/api/settings',patch);
   if(!r.ok)throw Error();
   sessionStorage.setItem('jobbot-open','volume');location.reload();
 }catch{out.textContent='Échec. Vérifie les valeurs et réessaie.';}
};`;

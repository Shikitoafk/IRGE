'use strict';
(()=>{
 if(!/^https?:$/.test(location.protocol)||new URLSearchParams(location.search).get('pitch')==='1')return;
 const drawing=$('drawing'),dock=$('workspaceDock'),viewer=$('resultViewer'),land=$('workspaceLandPanel');
 const utilities=$('workspaceUtilities'),budget=$('costEstimate'),documents=$('workspaceProjectPanel');
 const plot=$('siteDialog');
 const architect=$('projectAssistant'),architectHome=architect.parentElement,drawer=$('assistantDrawer'),architectContext=$('architectContext');
 const historyDialog=$('projectHistoryDialog'),historyList=$('projectHistoryList');
 const competition=document.body.dataset.competition==='true';
 const pilot=window.IRGEHostedPilot;
 const L=globalThis.IRGELocale;
 const t=(ru,en,kk)=>L?.t(ru,en,kk)??ru;
 const historyKey='irge-project-versions-v1'+(competition?':competition':''),dateFmt=new Intl.DateTimeFormat(L?.tag??'ru',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
 let activeProject=null,confirmedProject=false,initialView=false,versions=[];
 try{
  const saved=pilot?[]:JSON.parse(localStorage.getItem(historyKey)||'[]');
  if(Array.isArray(saved))versions=saved.filter(v=>v?.brief?.workspaceId&&v.brief.requestId&&Number.isFinite(v.at)&&
   (competition||v.brief.requestId!==window.IRGECompetitionBrief?.requestId));
 }catch{}
 const tools={plan:$('workspacePlan'),explore:$('workspaceExplore'),land:$('siteOpen'),budget:$('workspaceBudget'),project:$('workspaceProject')};
 function show(tool){
  const wasExploring=viewer.dataset.workspaceScene==='true';
  for(const [key,button] of Object.entries(tools))button.setAttribute('aria-pressed',String(key===tool));
  drawing.dataset.tool=tool;
  viewer.hidden=tool!=='plan'&&tool!=='explore';
  if(tool==='explore')viewer.dataset.workspaceScene='true';
  else if(wasExploring){delete viewer.dataset.workspaceScene;$('to2d').click();}
  if(tool!=='land'&&plot.open)plot.close();
  land.hidden=tool!=='land';
  utilities.hidden=tool!=='budget'&&tool!=='project';
  budget.hidden=tool!=='budget';budget.open=tool==='budget';
  documents.hidden=tool!=='project';
  if(tool==='project')inspectPlan();
 }
 function inspectPlan(){
  const plan=options[selected];
  if(!plan)return;
  $('conceptStatus').textContent=audit(plan).length?'Эскиз требует дополнительной проверки.':'Габариты, помещения и проходы согласованы в пределах эскиза.';
 }
 function showArchitectContext(){
  const plan=options[selected];
  if(!plan)return;
  architectContext.textContent=variantName(selected)+' · '+displayArea(plan.area);
  architectContext.hidden=false;
 }
 land.append(plot);
 $('siteClose').textContent='К плану';
 $('conceptCheck').hidden=false;
 tools.plan.onclick=()=>{show('plan');if($('plan').hidden)$('to2d').click();};
 tools.explore.onclick=()=>{
  if(confirmedProject&&!$('workspace').hasAttribute('data-film-house')){
   if(viewer.dataset.workspaceScene==='true')return;
   show('explore');
  }else show('plan');
  $('to3d').click();
 };
 for(const id of ['backToOffer','brandHome'])$(id).addEventListener('click',()=>{
  if(viewer.dataset.workspaceScene==='true')show('plan');
 },{capture:true});
 $('workspaceBudget').onclick=()=>show('budget');
 $('workspaceProject').onclick=()=>show('project');
 document.addEventListener('irge:workspace-land',()=>show('land'));
 document.addEventListener('irge:workspace-plan',()=>show('plan'));
 document.addEventListener('irge:project-context',e=>{
  activeProject=e.detail.workspaceId;
  confirmedProject=e.detail.customerFlow===true;
  initialView=confirmedProject;
  if(confirmedProject)tools.explore.removeAttribute('aria-haspopup');
  else tools.explore.setAttribute('aria-haspopup','dialog');
  show('plan');updateHistoryLinks();
 });
 document.addEventListener('irge:plan-rendered',()=>{
  showArchitectContext();
  if(drawing.dataset.tool==='project')inspectPlan();
 });
 function updateHistoryLinks(){
  if(pilot)return;
  $('savedProjectsOpen').hidden=!versions.length;
  $('projectHistoryOpen').hidden=!versions.some(v=>v.brief.workspaceId===activeProject);
 }
 document.addEventListener('irge:project-version',e=>{
  const brief=e.detail;
  if(!brief.workspaceId||!brief.requestId)return;
  if(initialView&&brief.customerFlow&&brief.planId&&!drawing.hidden&&!drawing.inert){
   initialView=false;
   document.dispatchEvent(new CustomEvent('irge:workspace-default-view',{detail:brief.planId}));
  }
  if(pilot)return;
  const index=versions.findIndex(v=>v.brief.workspaceId===brief.workspaceId&&v.brief.requestId===brief.requestId);
  if(index<0)versions.unshift({at:Date.now(),brief});
  else versions[index]={...versions[index],brief};
  try{localStorage.setItem(historyKey,JSON.stringify(versions));}
  catch{$('projectStorageStatus').textContent='Эта версия доступна до закрытия вкладки. Браузер не смог сохранить её.';}
  updateHistoryLinks();
 });
 function showHistory(onlyCurrent){
  historyList.replaceChildren();
  $('projectHistoryTitle').textContent=onlyCurrent?'История проекта':'Сохранённые проекты';
  const groups=new Map();
  for(const record of versions){
   const id=record.brief.workspaceId;
   if(onlyCurrent&&id!==activeProject)continue;
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id).push(record);
  }
  for(const records of groups.values()){
   const section=document.createElement('section'),heading=document.createElement('h3'),list=document.createElement('ul');
   heading.textContent=t('Дом','Home','Үй')+' · '+displayArea(records[0].brief.area);
   if(!onlyCurrent)section.append(heading);
   for(const record of records){
    const {brief,at}=record;
    const li=document.createElement('li'),button=document.createElement('button'),label=document.createElement('strong'),date=document.createElement('time');
    button.type='button';
    const count=brief.bed;
    label.textContent=[displayArea(brief.area),t('спален '+count,count+(count===1?' bedroom':' bedrooms'),count+' жатын бөлме'),
     t('вариант '+(brief.variant+1),'Option '+(brief.variant+1),(brief.variant+1)+'-нұсқа')].join(' · ');
    if(onlyCurrent?record===records[0]:brief.workspaceId===activeProject&&record===records[0])button.setAttribute('aria-current','true');
    date.dateTime=new Date(at).toISOString();date.textContent=dateFmt.format(at);
    button.append(label,date);
    button.onclick=()=>{historyDialog.close();document.dispatchEvent(new CustomEvent('irge:project-open',{detail:brief}));};
    li.append(button);list.append(li);
   }
   section.append(list);historyList.append(section);
  }
  historyDialog.showModal();
 }
 $('savedProjectsOpen').onclick=()=>showHistory(false);
 $('projectHistoryOpen').onclick=()=>showHistory(true);
 $('assistantOpen').onclick=()=>{
  if(drawer.open)return;
  drawer.append(architect);drawer.showModal();
  $('assistantOpen').setAttribute('aria-expanded','true');
 };
 drawer.addEventListener('close',()=>{
  architectHome.append(architect);
  $('assistantOpen').setAttribute('aria-expanded','false');
 });
 document.documentElement.dataset.workspaceTools='true';
 dock.hidden=false;
 show('plan');
 updateHistoryLinks();
})();

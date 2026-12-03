'use strict';
(()=>{
 if(!/^https?:$/.test(location.protocol)||new URLSearchParams(location.search).get('pitch')==='1')return;
 const drawing=$('drawing'),dock=$('workspaceDock'),viewer=$('resultViewer'),land=$('workspaceLandPanel');
 const utilities=$('workspaceUtilities'),budget=$('costEstimate'),documents=$('workspaceProjectPanel');
 const plot=$('siteDialog');
 const architect=$('projectAssistant'),architectHome=architect.parentElement,drawer=$('assistantDrawer'),architectContext=$('architectContext');
 const historyDialog=$('projectHistoryDialog'),historyList=$('projectHistoryList');
 const historyKey='irge-project-versions-v1',dateFmt=new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 let activeProject=null,versions=[];
 try{
  const saved=JSON.parse(localStorage.getItem(historyKey)||'[]');
  if(Array.isArray(saved))versions=saved.filter(v=>v?.brief?.workspaceId&&v.brief.requestId&&Number.isFinite(v.at));
 }catch{}
 const tools={plan:$('workspacePlan'),land:$('siteOpen'),budget:$('workspaceBudget'),project:$('workspaceProject')};
 function show(tool){
  for(const [key,button] of Object.entries(tools))button.setAttribute('aria-pressed',String(key===tool));
  drawing.dataset.tool=tool;
  viewer.hidden=tool!=='plan';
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
  architectContext.textContent=variantName(selected)+' · '+fmt(plan.area)+' м²';
  architectContext.hidden=false;
 }
 land.append(plot);
 $('siteClose').textContent='К плану';
 $('conceptCheck').hidden=false;
 $('workspacePlan').onclick=()=>{show('plan');$('to2d').click();};
 $('workspaceExplore').onclick=()=>{show('plan');$('to3d').click();};
 $('workspaceBudget').onclick=()=>show('budget');
 $('workspaceProject').onclick=()=>show('project');
 document.addEventListener('irge:workspace-land',()=>show('land'));
 document.addEventListener('irge:workspace-plan',()=>show('plan'));
 document.addEventListener('irge:project-context',e=>{activeProject=e.detail.workspaceId;show('plan');updateHistoryLinks();});
 document.addEventListener('irge:plan-rendered',()=>{
  showArchitectContext();
  if(drawing.dataset.tool==='project')inspectPlan();
 });
 function updateHistoryLinks(){
  $('savedProjectsOpen').hidden=!versions.length;
  $('projectHistoryOpen').hidden=!versions.some(v=>v.brief.workspaceId===activeProject);
 }
 document.addEventListener('irge:project-version',e=>{
  const brief=e.detail;
  if(!brief.workspaceId||!brief.requestId)return;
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
   heading.textContent='Дом · '+fmt(records[0].brief.area)+' м²';
   if(!onlyCurrent)section.append(heading);
   for(const record of records){
    const {brief,at}=record;
    const li=document.createElement('li'),button=document.createElement('button'),label=document.createElement('strong'),date=document.createElement('time');
    button.type='button';
    label.textContent=fmt(brief.area)+' м² · спален '+brief.bed+' · вариант '+(brief.variant+1);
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

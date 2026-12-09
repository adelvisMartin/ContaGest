import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Box, FormControlLabel, Paper, Stack, Switch, Typography } from '@mui/material';
import {
  CgButton, CgDataTable, CgPageHeader, CgProvider, CgSelect, CgState, CgStatusChip, CgTextField
} from '../components/ui/cg/CgPrimitives.jsx';
import { FiscalService, FISCAL_MODULES, FISCAL_DOCUMENT_KINDS } from '../services/fiscalService.js';
import { buildTaxpayerDraftSubmission } from '../services/taxpayerDraftForm.js';

const currentPeriod=()=>new Date().toISOString().slice(0,7);
const validFiscalPeriod=(value)=>/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value);
const taxLabel=(key,item)=>({iva:'IVA',igtf:'IGTF',islr:'ISLR',retIva:'Retención IVA',retIslr:'Retención ISLR',custom:item.label||'Otro tributo'}[key]||key);

function TaxesWorkspace({state,context}){
  const Store=context.Store,Toast=context.Toast;
  const [taxes,setTaxes]=useState(()=>structuredClone(state.quote?.taxes||{}));
  // Fiscal permissions and documents are live server state, not an offline
  // authority. Keep them in this workspace to avoid Store emission/remount.
  const [governance,setGovernance]=useState({capabilities:{}});
  const [documents,setDocuments]=useState([]);
  const [loading,setLoading]=useState(true);
  const fiscalRequest=useRef(0);
  const [saving,setSaving]=useState(false);
  const documentSubmitting=useRef(false);
  const [documentError,setDocumentError]=useState('');
  const [error,setError]=useState('');
  const [profiles,setProfiles]=useState([]);
  const [legalSources,setLegalSources]=useState([]);
  const [taxPreviewRequest,setTaxPreviewRequest]=useState({
    kind:'purchase',effectiveAt:new Date().toISOString(),taxableMinor:'',exemptMinor:'0',
    notSubjectMinor:'0',vatRuleKey:'',retainedVatRuleKey:'',retainedIslrRuleKey:''
  });
  const [taxPreviewResult,setTaxPreviewResult]=useState(null);
  const [taxPreviewBusy,setTaxPreviewBusy]=useState(false);
  const [taxPreviewError,setTaxPreviewError]=useState('');
  const [ivaApplications,setIvaApplications]=useState([]);
  const [ivaApplicationError,setIvaApplicationError]=useState('');
  const [ivaReconciliation,setIvaReconciliation]=useState(null);
  const [ivaReconciliationBusy,setIvaReconciliationBusy]=useState(false);
  const [ivaApplicationBusy,setIvaApplicationBusy]=useState('');
  const [ivaApplication,setIvaApplication]=useState({
    purchaseInvoiceId:'',ivaRuleKey:'',retentionRuleKey:'',
    reversalPeriod:currentPeriod(),reversalReason:''
  });
  const [fiscalRules,setFiscalRules]=useState([]);
  const [ruleEvidenceLoading,setRuleEvidenceLoading]=useState(true);
  const [ruleEvidenceError,setRuleEvidenceError]=useState('');
  const [decisionReason,setDecisionReason]=useState('');
  const [decisionBusy,setDecisionBusy]=useState('');
  const [profilesLoading,setProfilesLoading]=useState(true);
  const [profilesError,setProfilesError]=useState('');
  const [profileSaving,setProfileSaving]=useState(false);
  const [readinessPeriod,setReadinessPeriod]=useState(currentPeriod());
  const [compliance,setCompliance]=useState(null);
  const [complianceLoading,setComplianceLoading]=useState(false);
  const [complianceError,setComplianceError]=useState('');
  const complianceRequest=useRef(0);
  const [profileDraft,setProfileDraft]=useState({
    effectiveFrom:new Date().toISOString().slice(0,10),effectiveTo:'',jurisdiction:'',
    taxpayerCategory:'',activityCodes:'',sourceReference:'',sourceContentSha256:''
  });
  const [form,setForm]=useState({kind:'supporting_document',number:'',period:currentPeriod(),module:FISCAL_MODULES[0]?.value||'fiscal',payloadJson:'{}'});
  const notify=(message,tone='success')=>Toast?.show?.(message,tone);

  function saveTaxes(){
    Store.update((draft)=>{
      draft.quote=draft.quote||{};
      draft.quote.taxes=structuredClone(taxes);
    });
    notify('Tributos actualizados.','success');
  }

  async function loadFiscal(){
    const request=++fiscalRequest.current;
    setLoading(true);setError('');setGovernance({capabilities:{}});setDocuments([]);
    try{
      const status=await FiscalService.periods();
      if(request!==fiscalRequest.current)return;
      const docs=await FiscalService.documents();
      if(request!==fiscalRequest.current)return;
      if(!status||!status.capabilities||typeof status.capabilities!=='object'||Array.isArray(status.capabilities)||!Array.isArray(docs))
        throw new Error('La respuesta fiscal no tiene la estructura esperada.');
      setGovernance({...status,denied:false,loaded:true});setDocuments(docs);
    }catch(cause){
      if(request!==fiscalRequest.current)return;
      if(cause?.status===403){
        setGovernance({periods:[],capabilities:{},denied:true,loaded:true});
        return;
      }
      setError(cause?.message||'No se cargaron documentos fiscales.');
    }finally{
      if(request===fiscalRequest.current)setLoading(false);
    }
  }

  useEffect(()=>{
    void loadFiscal();
    return ()=>{fiscalRequest.current++;};
  },[]);

  async function loadProfiles(){
    setProfilesLoading(true);setProfilesError('');
    try{
      const records=await FiscalService.taxpayerProfiles();
      setProfiles(Array.isArray(records)?records:[]);
    }catch(cause){
      setProfiles([]);
      setProfilesError(cause.status===403?'PERMISSION DENIED: el perfil requiere fiscal.read.':cause.message||'No fue posible cargar los perfiles.');
    }finally{setProfilesLoading(false);}
  }
  useEffect(()=>{void loadProfiles();},[]);

  async function loadCompliancePeriod(period=readinessPeriod){
    if(!validFiscalPeriod(period))return;
    const request=++complianceRequest.current;
    setCompliance(null);setComplianceLoading(true);setComplianceError('');
    try{
      const report=await FiscalService.complianceReadiness(period);
      if(request!==complianceRequest.current)return;
      if(report?.period!==period)throw new Error('La evidencia recibida no corresponde al período solicitado.');
      setCompliance(report);
    }catch(cause){
      if(request!==complianceRequest.current)return;
      setCompliance(null);
      setComplianceError(cause?.message||'No fue posible consultar la evidencia del período.');
    }finally{
      if(request===complianceRequest.current)setComplianceLoading(false);
    }
  }
  function changeReadinessPeriod(value){
    if(value.length>7||value===readinessPeriod)return;
    // Invalidate synchronously before the next render/effect; an older
    // request cannot replace the selected month's evidence or loading state.
    complianceRequest.current++;
    setCompliance(null);setComplianceError('');setComplianceLoading(validFiscalPeriod(value));
    setReadinessPeriod(value);
  }
  useEffect(()=>{
    if(validFiscalPeriod(readinessPeriod))void loadCompliancePeriod(readinessPeriod);
    else{setCompliance(null);setComplianceError('');setComplianceLoading(false);}
    return ()=>{complianceRequest.current++;};
  },[readinessPeriod]);

  async function loadRuleEvidence(){
    setRuleEvidenceLoading(true);setRuleEvidenceError('');
    try{
      const [sources,rules]=await Promise.all([FiscalService.legalSources(),FiscalService.rules()]);
      setLegalSources(Array.isArray(sources)?sources:[]);
      setFiscalRules(Array.isArray(rules)?rules:[]);
    }catch(cause){
      setLegalSources([]);setFiscalRules([]);
      setRuleEvidenceError(cause?.status===403?'No autorizado para consultar fuentes o reglas fiscales.':cause?.message||'No se pudo cargar la evidencia fiscal.');
    }finally{setRuleEvidenceLoading(false);}
  }
  useEffect(()=>{void loadRuleEvidence();},[]);

  async function decideLegalEvidence(id,action){
    if(!decisionReason.trim()||decisionReason.trim().length<15)return notify('Documenta la decisión con al menos 15 caracteres.','error');
    if(decisionBusy)return;
    const key=`${action}:${id}`;
    setDecisionBusy(key);
    try{
      if(action==='review-source')await FiscalService.reviewLegalSource(id,true,decisionReason.trim());
      else if(action==='review-rule')await FiscalService.reviewRule(id,decisionReason.trim());
      else if(action==='activate-rule')await FiscalService.activateRule(id,decisionReason.trim());
      else throw new Error('Acción de gobernanza no autorizada.');
      setDecisionReason('');
      await loadRuleEvidence();
      notify('Decisión auditada por el servidor. Verifica el estado persistido.','success');
    }catch(cause){notify(cause?.message||'Operación fiscal rechazada.','error');}
    finally{setDecisionBusy('');}
  }

  async function decideProfile(profileId,action){
    if(decisionBusy)return;
    if(decisionReason.trim().length<15)return notify('Justifica la decisión con al menos 15 caracteres.','error');
    setDecisionBusy(`${action}:${profileId}`);
    try{
      if(action==='review')await FiscalService.reviewTaxpayerProfile(profileId,decisionReason.trim());
      else if(action==='activate')await FiscalService.activateTaxpayerProfile(profileId,decisionReason.trim());
      else throw new Error('Acción inválida');
      setDecisionReason('');
      await loadProfiles();
      notify('Perfil tributario actualizado con auditoría del servidor.','success');
    }catch(cause){notify(cause?.message||'Perfil rechazado por el servidor.','error');}
    finally{setDecisionBusy('');}
  }

  async function loadIvaApplications(){
    try{
      const records=await FiscalService.vatWithholdingApplications();
      setIvaApplications(Array.isArray(records)?records:[]);
      setIvaApplicationError('');
    }catch(error){
      setIvaApplications([]);
      setIvaApplicationError(error?.message||'No se pudo consultar las aplicaciones IVA.');
    }
  }
  useEffect(()=>{void loadIvaApplications();},[]);

  async function loadVatReconciliation(){
    setIvaReconciliationBusy(true);
    try{
      const report=await FiscalService.reconcileVatWithholding(ivaApplication.reversalPeriod);
      setIvaReconciliation(report);
    }catch(error){
      setIvaReconciliation(null);
      setIvaApplicationError(error?.message||'No se pudo conciliar el libro interno RETIVA.');
    }finally{setIvaReconciliationBusy(false);}
  }

  async function applyIvaWithholding(event){
    event.preventDefault();
    if(ivaApplicationBusy)return;
    setIvaApplicationBusy('apply');setIvaApplicationError('');
    try{
      const created=await FiscalService.applyVatWithholding({
        purchaseInvoiceId:ivaApplication.purchaseInvoiceId.trim(),
        ivaRuleKey:ivaApplication.ivaRuleKey,
        retentionRuleKey:ivaApplication.retentionRuleKey
      });
      await loadIvaApplications();
      notify(`Aplicación contable interna registrada: ${created?.id||'verifica el historial'}`,'success');
      setIvaApplication(old=>({...old,purchaseInvoiceId:''}));
    }catch(error){setIvaApplicationError(error?.message||'La aplicación fue rechazada por la autoridad fiscal.');}
    finally{setIvaApplicationBusy('');}
  }
  async function reverseIvaWithholding(id){
    if(ivaApplicationBusy)return;
    if(ivaApplication.reversalReason.trim().length<15)return notify('El reverso requiere un motivo de al menos 15 caracteres.','error');
    setIvaApplicationBusy(id);setIvaApplicationError('');
    try{
      await FiscalService.reverseVatWithholding(id,{
        fiscalPeriod:ivaApplication.reversalPeriod,
        reason:ivaApplication.reversalReason.trim()
      });
      await loadIvaApplications();
      notify('Reverso contable registrado; el original permanece intacto.','success');
    }catch(error){setIvaApplicationError(error?.message||'No se pudo reversar la aplicación.');}
    finally{setIvaApplicationBusy('');}
  }

  async function previewTaxPosting(event){
    event.preventDefault();setTaxPreviewBusy(true);setTaxPreviewError('');setTaxPreviewResult(null);
    try{
      const minor=(input)=>{
        if(!/^\\d{1,15}$/.test(String(input)))throw new Error('Usa números enteros no negativos en céntimos.');
        const parsed=Number(input);
        if(!Number.isSafeInteger(parsed))throw new Error('Importe fuera del rango permitido.');
        return parsed;
      };
      const body={
        kind:taxPreviewRequest.kind,effectiveAt:taxPreviewRequest.effectiveAt,
        taxableMinor:minor(taxPreviewRequest.taxableMinor),exemptMinor:minor(taxPreviewRequest.exemptMinor),
        notSubjectMinor:minor(taxPreviewRequest.notSubjectMinor),vatRuleKey:taxPreviewRequest.vatRuleKey,
        ...(taxPreviewRequest.retainedVatRuleKey?{retainedVatRuleKey:taxPreviewRequest.retainedVatRuleKey}:{}),
        ...(taxPreviewRequest.retainedIslrRuleKey?{retainedIslrRuleKey:taxPreviewRequest.retainedIslrRuleKey}:{})
      };
      const preview=await FiscalService.previewReviewedTaxEvent(body);
      if(preview?.mode!=='NON_POSTING_PREVIEW')throw new Error('La respuesta no es una vista previa segura.');
      setTaxPreviewResult(preview);
    }catch(cause){setTaxPreviewError(cause?.message||'No se pudo obtener la simulación fiscal.');}
    finally{setTaxPreviewBusy(false);}
  }

  async function submitProfileDraft(event){
    event.preventDefault();
    if(!governance.capabilities?.close)return notify('El servidor no habilitó fiscal.close.','error');
    setProfileSaving(true);
    try{
      const payload=buildTaxpayerDraftSubmission(profileDraft);
      const saved=await FiscalService.captureTaxpayerProfileDraft(payload);
      if(saved?.status!=='DRAFT')throw new Error('Respuesta fiscal inesperada; no se confirmó el borrador.');
      await loadProfiles();
      notify('Perfil tributario guardado como BORRADOR, sin activar reglas fiscales.','success');
    }catch(cause){notify(`No se guardó el borrador tributario: ${cause.message}`,'error');}
    finally{setProfileSaving(false);}
  }

  async function submitDocument(event){
    event.preventDefault();
    if(saving||loading||!governance.capabilities?.manageDocuments)return;
    if(documentSubmitting.current)return;
    setDocumentError('');
    const number=form.number.trim();
    if(!validFiscalPeriod(form.period)||!number){
      setDocumentError('Introduce un número y un período fiscal válidos.');
      return;
    }
    let payload={};
    try{
      if(String(form.payloadJson||'').trim())payload=JSON.parse(form.payloadJson);
      if(!payload||Array.isArray(payload)||typeof payload!=='object')throw new Error('El payload debe ser un objeto JSON.');
    }catch{
      setDocumentError('El contenido opcional debe ser un objeto JSON válido, por ejemplo {}.');
      return;
    }
    documentSubmitting.current=true;
    setSaving(true);
    try{
      const command={kind:form.kind,number,period:form.period,module:'fiscal',payload};
      const record=await FiscalService.createDocument(command);
      if(!record?.id||record.status!=='external'||record.legalProvenance!=='UNVERIFIED_EXTERNAL'||
        record.number!==command.number||record.period!==command.period||record.kind!==command.kind){
        throw new Error('La respuesta no confirma el registro externo solicitado.');
      }
      notify('Soporte externo registrado y auditado. No es un documento fiscal certificado.','success');
      setForm({kind:'supporting_document',number:'',period:currentPeriod(),module:'fiscal',payloadJson:'{}'});
      await loadFiscal();
    }catch(cause){
      setDocumentError(`No se confirmó el registro: ${cause?.message||'Error'}. Consulta los documentos antes de intentar nuevamente.`);
    }finally{
      documentSubmitting.current=false;
      setSaving(false);
    }
  }

  const columns=[
    {key:'createdAt',label:'Fecha',render:(doc)=>doc.createdAt?new Date(doc.createdAt).toLocaleString('es-VE'):'—'},
    {key:'kind',label:'Tipo'},{key:'number',label:'Número'},{key:'period',label:'Período'},{key:'module',label:'Módulo'},
    {key:'status',label:'Estado',render:(doc)=><CgStatusChip size="small"
      label={doc.status==='external'?'EXTERNO · NO VERIFICADO':doc.status==='issued'?'EMITIDO INTERNAMENTE':String(doc.status||'SIN ESTADO').toUpperCase()}
      tone="warning"/>},
    {key:'hash',label:'Hash',render:(doc)=><Typography variant="caption" sx={{fontFamily:'monospace'}} title={doc.hash}>{String(doc.hash||'').slice(0,12)}{doc.hash?'…':''}</Typography>}
  ];
  const complianceColumns=[
    {key:'kind',label:'Obligación'},
    {key:'amountExact',label:'Monto registrado (no determinado)'},
    {key:'internalStatus',label:'Estado interno'},
    {key:'externalFiling',label:'Presentación externa',render:()=> <CgStatusChip size="small" label="SIN VERIFICACIÓN OFICIAL" tone="warning"/>},
    {key:'bankReconciliation',label:'Conciliación',render:()=> <CgStatusChip size="small" label="NO CERTIFICADA" tone="warning"/>}
  ];
  const legalSourceColumns=[
    {key:'reference',label:'Referencia normativa'},
    {key:'sourceType',label:'Tipo'},
    {key:'status',label:'Revisión',render:(row)=><CgStatusChip size="small" label={row.status} tone={row.status==='REVIEWED'?'success':'warning'}/>},
    {key:'contentSha256',label:'Huella SHA-256',render:(row)=><Typography variant="caption" sx={{fontFamily:'monospace'}} title={row.contentSha256}>{String(row.contentSha256||'').slice(0,16)}…</Typography>},
    {key:'reviewedBy',label:'Revisor',render:(row)=>row.reviewedBy||'Pendiente'},
    {key:'action',label:'Acción auditada',render:(row)=>row.status==='DRAFT'&&governance.capabilities?.close?
      <CgButton disabled={Boolean(decisionBusy)||decisionReason.trim().length<15} onClick={()=>decideLegalEvidence(row.id,'review-source')}>Revisar fuente</CgButton>:'—'}
  ];
  const fiscalRuleColumns=[
    {key:'ruleKey',label:'Regla/selector'},
    {key:'version',label:'Versión'},
    {key:'status',label:'Estado',render:(row)=><CgStatusChip size="small" label={row.status||'DRAFT'} tone={row.status==='ACTIVE'?'success':'warning'}/>},
    {key:'legalSourceSha256',label:'Fuente',render:(row)=><Typography variant="caption" sx={{fontFamily:'monospace'}}>{row.legalSourceSha256?String(row.legalSourceSha256).slice(0,16)+'…':'Sin fuente revisada'}</Typography>},
    {key:'effectiveFrom',label:'Desde UTC',render:(row)=>String(row.effectiveFrom||'').slice(0,10)},
    {key:'action',label:'Acción auditada',render:(row)=>{
      if(row.status==='DRAFT'&&governance.capabilities?.close)return <CgButton disabled={Boolean(decisionBusy)||decisionReason.trim().length<15} onClick={()=>decideLegalEvidence(row.id,'review-rule')}>Revisar regla</CgButton>;
      if(row.status==='REVIEWED'&&governance.capabilities?.activateRules)return <CgButton disabled={Boolean(decisionBusy)||decisionReason.trim().length<15} onClick={()=>decideLegalEvidence(row.id,'activate-rule')}>Activar regla</CgButton>;
      return '—';
    }}
  ];
  const profileColumns=[
    {key:'version',label:'Versión'},
    {key:'rifSnapshot',label:'RIF de captura'},
    {key:'jurisdiction',label:'Jurisdicción'},
    {key:'taxpayerCategory',label:'Categoría propuesta'},
    {key:'activityCodes',label:'Actividades',render:(record)=>Array.isArray(record.activityCodes)?record.activityCodes.join(', '):'—'},
    {key:'effectiveFrom',label:'Vigente desde (propuesto)',render:(record)=>String(record.effectiveFrom||'').slice(0,10)},
    {key:'status',label:'Estado',render:(record)=><CgStatusChip size="small" label={String(record.status||'DRAFT')} tone={record.status==='ACTIVE'?'success':'warning'}/>},
    {key:'sourceReference',label:'Referencia de origen'},
    {key:'action',label:'Decisión',render:(record)=>{
      if(record.status==='DRAFT'&&governance.capabilities?.close)
        return <CgButton disabled={Boolean(decisionBusy)||decisionReason.trim().length<15}
          onClick={()=>decideProfile(record.id,'review')}>Revisar perfil</CgButton>;
      if(record.status==='REVIEWED'&&governance.capabilities?.activateProfiles)
        return <CgButton disabled={Boolean(decisionBusy)||decisionReason.trim().length<15}
          onClick={()=>decideProfile(record.id,'activate')}>Activar perfil</CgButton>;
      return '—';
    }}
  ];
  const updateProfile=(key)=>(event)=>setProfileDraft((current)=>({...current,[key]:event.target.value}));

  return <Stack gap={1.5}>
    <CgPageHeader eyebrow="Tributos" title="Configuración tributaria y documentos fiscales" description="Alícuotas operativas separadas del registro fiscal tenant-scoped y auditable." actions={<CgButton onClick={saveTaxes}>Guardar</CgButton>}/>
    <Box aria-busy={loading}>
      {error?<Stack spacing={1}>
        <CgState severity="warning" title="Carga fiscal incompleta">{error}</CgState>
        <CgButton variant="outlined" onClick={()=>void loadFiscal()}>Reintentar consulta fiscal</CgButton>
      </Stack>:null}
      {loading?<CgState severity="info" title="Actualizando">Cargando documentos fiscales.</CgState>:null}
    </Box>

    <Paper variant="outlined" sx={{p:1.5}}>
      <Typography variant="h6">Perfil tributario · Versiones y revisión</Typography>
      <Typography variant="body2" color="text.secondary" sx={{mb:1}}>
        Sólo candidatos versionados y auditados para el tenant. El registro de un borrador no activa reglas fiscales, ni determina por sí solo la clasificación legal del contribuyente.
      </Typography>
      {profilesLoading?<CgState severity="info" title="Cargando perfiles">Consultando los borradores del servidor.</CgState>:null}
      {profilesError?<CgState severity="error" title="Sin acceso a perfiles">{profilesError}</CgState>:null}
      {!profilesError&&!profilesLoading?<CgDataTable columns={profileColumns} rows={profiles} empty="Sin perfiles tributarios capturados"/>:null}
      {governance.capabilities?.close?
        <Box component="form" onSubmit={submitProfileDraft} sx={{mt:1.5}}>
          <Typography variant="subtitle1">Capturar candidato documentado</Typography>
          <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',md:'repeat(2,minmax(0,1fr))'},gap:1,mt:1}}>
            <CgTextField label="Inicio de vigencia propuesta (UTC)" type="date" required InputLabelProps={{shrink:true}} value={profileDraft.effectiveFrom} onChange={updateProfile('effectiveFrom')}/>
            <CgTextField label="Fin de vigencia propuesta (opcional, UTC)" type="date" InputLabelProps={{shrink:true}} value={profileDraft.effectiveTo} onChange={updateProfile('effectiveTo')}/>
            <CgTextField label="Jurisdicción documentada" required inputProps={{minLength:3,maxLength:120}} value={profileDraft.jurisdiction} onChange={updateProfile('jurisdiction')}/>
            <CgTextField label="Categoría tributaria propuesta" required inputProps={{minLength:3,maxLength:80}} value={profileDraft.taxpayerCategory} onChange={updateProfile('taxpayerCategory')}/>
            <CgTextField label="Códigos de actividad (separados por coma)" required value={profileDraft.activityCodes} onChange={updateProfile('activityCodes')}/>
            <CgTextField label="Referencia de fuente verificable" required inputProps={{minLength:3,maxLength:240}} value={profileDraft.sourceReference} onChange={updateProfile('sourceReference')}/>
            <CgTextField label="SHA-256 del contenido de la fuente (64 hex)" required inputProps={{minLength:64,maxLength:64,pattern:'[A-Fa-f0-9]{64}'}} value={profileDraft.sourceContentSha256} onChange={updateProfile('sourceContentSha256')}/>
          </Box>
          <CgButton type="submit" disabled={profileSaving} sx={{mt:1}}>{profileSaving?'Guardando borrador…':'Guardar perfil como BORRADOR'}</CgButton>
        </Box>
        :<CgState severity="info" title="Captura restringida">Se necesita el permiso fiscal.close para registrar borradores tributarios.</CgState>}
    </Paper>

    <Paper variant="outlined" sx={{p:1.5}}>
      <Typography variant="h6">Fuentes legales y reglas versionadas · auditoría</Typography>
      <Typography variant="body2" color="text.secondary" sx={{mb:1}}>
        La captura de una fuente no certifica una tasa. Sólo reglas con fuente revisada, aprobación independiente y activación del servidor pueden alimentar documentos. No se precargan porcentajes legales.
      </Typography>
      {ruleEvidenceError?<CgState severity="error" title="Evidencia fiscal no disponible">{ruleEvidenceError}</CgState>:null}
      {ruleEvidenceLoading?<CgState severity="info" title="Consultando gobernanza">Cargando fuentes y reglas del servidor.</CgState>:null}
      {!ruleEvidenceLoading&&!ruleEvidenceError?<>
        <CgTextField fullWidth label="Motivo de revisión o activación (15–500 caracteres)" value={decisionReason}
          inputProps={{minLength:15,maxLength:500}} onChange={(event)=>setDecisionReason(event.target.value)}/>
        <Typography variant="subtitle1" sx={{mt:1}}>Fuentes legales capturadas</Typography>
        <Box sx={{maxWidth:'100%',overflowX:'auto'}}><CgDataTable columns={legalSourceColumns} rows={legalSources} empty="No hay fuentes legales capturadas"/></Box>
        <Typography variant="subtitle1" sx={{mt:1}}>Versiones fiscales</Typography>
        <Box sx={{maxWidth:'100%',overflowX:'auto'}}><CgDataTable columns={fiscalRuleColumns} rows={fiscalRules} empty="No hay reglas fiscales versionadas"/></Box>
      </>:null}
    </Paper>

    <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'repeat(2,minmax(0,1fr))',lg:'repeat(3,minmax(0,1fr))'},gap:1}}>
      {Object.entries(taxes).map(([key,item])=><Paper key={key} variant="outlined" sx={{p:1.4}}>
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
          <Box><Typography variant="h6">{taxLabel(key,item)}</Typography><Typography variant="caption" color="text.secondary">Parámetro visual/comercial legado; no es alícuota legal revisada ni sustituye reglas fiscales ACTIVE.</Typography></Box>
          <FormControlLabel control={<Switch checked={Boolean(item.active)} onChange={(e)=>setTaxes((current)=>({...current,[key]:{...current[key],active:e.target.checked}}))}/>} label={<CgStatusChip size="small" label={item.active?'Activo':'Inactivo'} tone={item.active?'success':'default'}/>}/>
        </Stack>
        <CgTextField sx={{mt:1}} fullWidth label="Alícuota %" type="number" inputProps={{step:.01,min:0}} value={item.rate||0} onChange={(e)=>setTaxes((current)=>({...current,[key]:{...current[key],rate:Number(e.target.value||0)}}))}/>
      </Paper>)}
    </Box>

    <Paper variant="outlined" sx={{p:1.5}}>
      <Typography variant="h6">Simulación fiscal revisada · Sin contabilizar</Typography>
      <Typography variant="body2" color="text.secondary" sx={{mb:1}}>
        La fuente y la regla deben estar revisadas y activas; se exige perfil tributario vigente y cuentas semánticas válidas.
        No emite comprobantes, no altera asientos ni determina automáticamente obligaciones ante SENIAT.
      </Typography>
      {taxPreviewError?<CgState severity="error" title="Simulación bloqueada">{taxPreviewError}</CgState>:null}
      <Box component="form" onSubmit={previewTaxPosting} sx={{display:'grid',gap:1}}>
        <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'repeat(2,minmax(0,1fr))'},gap:1}}>
          <CgSelect label="Evento" value={taxPreviewRequest.kind}
            onChange={e=>setTaxPreviewRequest(c=>({...c,kind:e.target.value}))}
            options={[{value:'purchase',label:'Compra / retención por pagar'},{value:'sale',label:'Venta / retención por cobrar'}]}/>
          <CgTextField label="Fecha UTC de aplicación" required
            value={taxPreviewRequest.effectiveAt}
            onChange={e=>setTaxPreviewRequest(c=>({...c,effectiveAt:e.target.value}))}/>
          <CgTextField label="Gravado (céntimos)" required type="number" inputProps={{step:1,min:0}}
            value={taxPreviewRequest.taxableMinor}
            onChange={e=>setTaxPreviewRequest(c=>({...c,taxableMinor:e.target.value}))}/>
          <CgTextField label="Exento (céntimos)" required type="number" inputProps={{step:1,min:0}}
            value={taxPreviewRequest.exemptMinor}
            onChange={e=>setTaxPreviewRequest(c=>({...c,exemptMinor:e.target.value}))}/>
          <CgTextField label="No sujeto (céntimos)" required type="number" inputProps={{step:1,min:0}}
            value={taxPreviewRequest.notSubjectMinor}
            onChange={e=>setTaxPreviewRequest(c=>({...c,notSubjectMinor:e.target.value}))}/>
          <CgSelect label="IVA: regla activa" value={taxPreviewRequest.vatRuleKey}
            onChange={e=>setTaxPreviewRequest(c=>({...c,vatRuleKey:e.target.value}))}
            options={[{value:'',label:'Elegir regla IVA'},...fiscalRules
              .filter(r=>r.status==='ACTIVE'&&/^iva[.:]/i.test(r.ruleKey))
              .map(r=>({value:r.ruleKey,label:`${r.ruleKey} · v${r.version}`}))]}/>
          <CgSelect label="Retención IVA (opcional)" value={taxPreviewRequest.retainedVatRuleKey}
            onChange={e=>setTaxPreviewRequest(c=>({...c,retainedVatRuleKey:e.target.value}))}
            options={[{value:'',label:'Sin retención IVA'},...fiscalRules
              .filter(r=>r.status==='ACTIVE'&&/^ret_iva[.:]/i.test(r.ruleKey))
              .map(r=>({value:r.ruleKey,label:`${r.ruleKey} · v${r.version}`}))]}/>
          <CgSelect label="Retención ISLR (opcional)" value={taxPreviewRequest.retainedIslrRuleKey}
            onChange={e=>setTaxPreviewRequest(c=>({...c,retainedIslrRuleKey:e.target.value}))}
            options={[{value:'',label:'Sin retención ISLR'},...fiscalRules
              .filter(r=>r.status==='ACTIVE'&&/^islr[.:]/i.test(r.ruleKey))
              .map(r=>({value:r.ruleKey,label:`${r.ruleKey} · v${r.version}`}))]}/>
        </Box>
        <CgButton type="submit" disabled={taxPreviewBusy||!taxPreviewRequest.vatRuleKey}>
          {taxPreviewBusy?'Verificando evidencia…':'Simular Debe/Haber sin contabilizar'}
        </CgButton>
      </Box>
      {taxPreviewResult?<>
        <Typography variant="subtitle1" sx={{mt:1}}>Importes (céntimos)</Typography>
        <Typography variant="body2">IVA: {taxPreviewResult.vatMinor} · Retención IVA: {taxPreviewResult.retainedVatMinor} · Retención ISLR: {taxPreviewResult.retainedIslrMinor} · Neto: {taxPreviewResult.netMinor}</Typography>
        <CgDataTable columns={[
          {key:'role',label:'Rol contable'},{key:'accountCode',label:'Cuenta'},
          {key:'debit',label:'Debe'},{key:'credit',label:'Haber'}
        ]} rows={taxPreviewResult.accountLines||[]} empty="Sin líneas contables"/>
        <Typography variant="caption" color="text.secondary">Resultado no contabilizado. No es comprobante fiscal ni certificado de retención.</Typography>
      </>:null}
    </Paper>

    <Paper variant="outlined" sx={{p:1.5}}>
      <Typography variant="h6">Retención IVA · Aplicación contable interna</Typography>
      <Typography variant="body2" color="text.secondary" sx={{mb:1}}>
        Vincula la compra VES ya contabilizada, su proveedor ordinario y el perfil de agente especial revisado
        con las reglas IVA y RET_IVA activas. El servidor determina el abono en cuenta desde el asiento original
        y valida importes, cuentas, período e idempotencia. Esto <strong>no</strong> crea ni sustituye el comprobante
        formal exigido por SENIAT; no habilitar su uso como documento de retención.
      </Typography>
      {ivaApplicationError?<CgState severity="error" title="Operación no autorizada">{ivaApplicationError}</CgState>:null}
      {governance.capabilities?.postWithholding?
        <Box component="form" onSubmit={applyIvaWithholding} sx={{display:'grid',gap:1}}>
          <CgTextField fullWidth required label="ID UUID de la factura de compra contabilizada"
            value={ivaApplication.purchaseInvoiceId}
            onChange={event=>setIvaApplication(x=>({...x,purchaseInvoiceId:event.target.value}))}/>
          <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'repeat(2,minmax(0,1fr))'},gap:1}}>
            <CgSelect label="Regla IVA de la factura" value={ivaApplication.ivaRuleKey}
              onChange={event=>setIvaApplication(x=>({...x,ivaRuleKey:event.target.value}))}
              options={[{value:'',label:'Selecciona IVA vigente'},...fiscalRules
                .filter(x=>x.status==='ACTIVE'&&/^iva[.:]/i.test(x.ruleKey))
                .map(x=>({value:x.ruleKey,label:`${x.ruleKey} · v${x.version}`}))]}/>
            <CgSelect label="Regla retención IVA del abono" value={ivaApplication.retentionRuleKey}
              onChange={event=>setIvaApplication(x=>({...x,retentionRuleKey:event.target.value}))}
              options={[{value:'',label:'Selecciona retención vigente'},...fiscalRules
                .filter(x=>x.status==='ACTIVE'&&/^ret_iva[.:]/i.test(x.ruleKey))
                .map(x=>({value:x.ruleKey,label:`${x.ruleKey} · v${x.version}`}))]}/>
          </Box>
          <CgButton type="submit" disabled={Boolean(ivaApplicationBusy)||
            !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(ivaApplication.purchaseInvoiceId)||
            !ivaApplication.ivaRuleKey||!ivaApplication.retentionRuleKey}>
            {ivaApplicationBusy==='apply'?'Comprobando compra y asiento…':'Registrar aplicación contable interna'}
          </CgButton>
        </Box>:null}
      <Typography variant="subtitle1" sx={{mt:2}}>Historial de aplicaciones y reversos</Typography>
      <CgDataTable columns={[
        {key:'purchaseInvoiceId',label:'Compra origen'},
        {key:'period',label:'Período'},
        {key:'withheldMinor',label:'Retenido (céntimos)'},
        {key:'status',label:'Estado',render:r=><CgStatusChip size="small"
          label={r.status} tone={r.status==='REVERSED'?'warning':'success'}/>},
        {key:'action',label:'Reverso auditado',render:r=>governance.capabilities?.reverseWithholding&&r.status==='POSTED'?
          <CgButton disabled={Boolean(ivaApplicationBusy)||ivaApplication.reversalReason.trim().length<15}
            onClick={()=>reverseIvaWithholding(r.id)}>Reversar</CgButton>:'—'}
      ]} rows={ivaApplications} empty="No hay aplicaciones internas registradas"/>
      {governance.capabilities?.reverseWithholding?
        <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'1fr 2fr'},gap:1,mt:1}}>
          <CgTextField label="Período del reverso (AAAA-MM)" value={ivaApplication.reversalPeriod}
            onChange={event=>setIvaApplication(x=>({...x,reversalPeriod:event.target.value}))}/>
          <CgTextField label="Motivo del reverso (mínimo 15 caracteres)" value={ivaApplication.reversalReason}
            onChange={event=>setIvaApplication(x=>({...x,reversalReason:event.target.value}))}/>
        </Box>:null}
      <Stack direction="row" spacing={1} sx={{mt:1}}>
        <CgButton onClick={loadIvaApplications} disabled={Boolean(ivaApplicationBusy)}>Actualizar historial</CgButton>
        <CgButton onClick={loadVatReconciliation}
          disabled={ivaReconciliationBusy||Boolean(ivaApplicationBusy)}>
          {ivaReconciliationBusy?'Conciliando…':'Conciliar período (interno)'}
        </CgButton>
      </Stack>
      {ivaReconciliation?<>
        <Typography variant="subtitle1" sx={{mt:1}}>
          {ivaReconciliation.status==='RECONCILED_INTERNAL_ONLY'
            ?'Conciliado internamente · NO certificado SENIAT'
            :'Conciliación pendiente / bloqueada'}
        </Typography>
        <Typography variant="body2">
          Aplicaciones: {ivaReconciliation.applicationCount} · Retenido bruto (céntimos): {ivaReconciliation.grossWithheldMinor}
          {' · '} Reversado: {ivaReconciliation.reversedMinor}
          {' · '} Saldo pendiente: {ivaReconciliation.netOutstandingMinor}
          {' · '} Incidencias: {ivaReconciliation.issueCount}
        </Typography>
        <CgDataTable columns={[
          {key:'purchaseInvoiceId',label:'Compra'},
          {key:'status',label:'Estado'},
          {key:'withheldMinor',label:'Retenido (céntimos)'},
          {key:'blockingIssues',label:'Alertas',render:r=>r.blockingIssues?.join(', ')||'Sin diferencias'}
        ]} rows={ivaReconciliation.rows||[]} empty="Sin evidencia del período: NO certificado"/>
        <Typography variant="caption" color="text.secondary">
          Conciliación interna únicamente. No acredita presentación, enteramiento ni entrega de comprobantes.
        </Typography>
      </>:null}
    </Paper>

    <Paper variant="outlined" sx={{p:1.5}}>
      <Typography variant="h6">Centro de cumplimiento fiscal · diagnóstico por período</Typography>
      <Typography variant="body2" color="text.secondary">
        Datos internos existentes, no una declaración ante SENIAT ni una autorización de pago.
        Los saldos reflejan registros, no obligaciones legalmente determinadas.
      </Typography>
      <Stack direction={{xs:'column',sm:'row'}} spacing={1} alignItems={{sm:'center'}} sx={{mt:1}}>
        <CgTextField label="Período fiscal (AAAA-MM)" value={readinessPeriod}
          inputProps={{pattern:'[0-9]{4}-(0[1-9]|1[0-2])',maxLength:7}}
          error={!validFiscalPeriod(readinessPeriod)}
          helperText={!validFiscalPeriod(readinessPeriod)?'Introduce un mes válido, por ejemplo 2026-12.':'Período que se consultará en el servidor.'}
          onChange={(event)=>changeReadinessPeriod(event.target.value)}/>
        <CgButton disabled={complianceLoading||!validFiscalPeriod(readinessPeriod)}
          onClick={()=>void loadCompliancePeriod()}>{complianceLoading?'Consultando…':'Actualizar evidencia'}</CgButton>
      </Stack>
      {complianceLoading?<CgState severity="info" title="Consultando">Leyendo evidencia interna del período.</CgState>:null}
      {complianceError?<CgState severity="warning" title="Evidencia no disponible">{complianceError}</CgState>:null}
      {compliance?.period===readinessPeriod && !complianceLoading?<>
        <CgState severity="warning" title="NO APTO PARA DECLARAR O PAGAR">
          Período {compliance.period}. Estado: {compliance.status}. Existen {compliance.blockers?.length||0} bloqueos de procedencia,
          presentación o conciliación. No se verificó información ante la autoridad fiscal.
        </CgState>
        <Typography variant="caption" color="text.secondary">
          Documentos fiscales registrados: {compliance.fiscalDocumentCount||0}.
          Saldos internos IVA débito: {compliance.taxPeriod?.recordedBalancesExact?.ivaDebit||'—'};
          IVA crédito: {compliance.taxPeriod?.recordedBalancesExact?.ivaCredit||'—'};
          IGTF pagado registrado: {compliance.taxPeriod?.recordedBalancesExact?.igtfPaid||'—'}.
        </Typography>
        <CgDataTable columns={complianceColumns} rows={compliance.declarations||[]}
          empty="Sin declaraciones registradas para este período"/>
      </>:null}
    </Paper>

    <Paper variant="outlined" sx={{p:1.5}}>
      <Typography variant="h6">Documentos fiscales</Typography>
      <Typography variant="caption" color="text.secondary">El registro manual admite únicamente soportes externos, sin emitir facturas ni comprobantes tributarios. Para documentos regulados se requiere el flujo de reglas y perfil ACTIVE; no constituye certificación SENIAT.</Typography>
      <Box mt={1.2}>
        {loading?<CgState severity="info" title="Verificando permisos">Consultando la autorización vigente.</CgState>
        :error?<CgState severity="warning" title="Registro no disponible">Vuelve a consultar la información fiscal antes de registrar un documento.</CgState>
        :governance.capabilities?.manageDocuments?
          <Box component="form" onSubmit={submitDocument} aria-busy={saving}>
            {documentError?<CgState severity="error" title="Registro externo no confirmado">{documentError}</CgState>:null}
            <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'repeat(2,minmax(0,1fr))',lg:'repeat(4,minmax(0,1fr))'},gap:1}}>
              <CgSelect label="Tipo documento externo" disabled={saving} value={form.kind} onChange={(e)=>setForm({...form,kind:e.target.value})} options={FISCAL_DOCUMENT_KINDS.filter(x=>['supporting_document','other'].includes(x.value))}/>
              <CgTextField label="Número" required disabled={saving} value={form.number} onChange={(e)=>setForm({...form,number:e.target.value})}/>
              <CgTextField label="Período" required disabled={saving} inputProps={{pattern:'[0-9]{4}-(0[1-9]|1[0-2])',maxLength:7}}
                error={!validFiscalPeriod(form.period)} helperText="AAAA-MM" value={form.period} onChange={(e)=>setForm({...form,period:e.target.value})}/>
              <CgTextField label="Ámbito del registro" value="Fiscal general" InputProps={{readOnly:true}}
                helperText="Soporte externo; no comprobante SENIAT."/>
            </Box>
            <CgTextField sx={{mt:1}} fullWidth label="Datos adicionales (JSON opcional)" disabled={saving} multiline minRows={2} value={form.payloadJson} onChange={(e)=>setForm({...form,payloadJson:e.target.value})}/>
            <CgButton type="submit" disabled={saving||!validFiscalPeriod(form.period)||!form.number.trim()} sx={{mt:1}}>{saving?'Registrando…':'Registrar soporte externo'}</CgButton>
          </Box>
          :<CgState severity={governance.denied?'error':'info'} title={governance.denied?'PERMISSION DENIED':'SOLO LECTURA'}>El servidor no habilitó <code>fiscal.manage_documents</code> para esta sesión.</CgState>}
      </Box>
    </Paper>

    <Box sx={{maxWidth:'100%',overflowX:'auto'}} aria-busy={loading}>
      {!loading&&!error&&!governance.denied&&governance.loaded?
        <CgDataTable columns={columns} rows={documents} empty="Sin documentos fiscales registrados"/>
        :null}
    </Box>
  </Stack>;
}

let activeRoot=null;
export const TaxesPage={
  render(){return '<section class="cg-page-stack"><div id="taxesReactRoot"></div></section>';},
  mount(state,context){
    const host=document.getElementById('taxesReactRoot');
    if(!host)return;
    try{activeRoot?.unmount();}catch{}
    activeRoot=createRoot(host);
    activeRoot.render(<CgProvider state={state}><TaxesWorkspace state={state} context={context}/></CgProvider>);
  }
};

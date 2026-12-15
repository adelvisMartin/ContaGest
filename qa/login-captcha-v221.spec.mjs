import { test, expect } from '@playwright/test';

const challenge=(suffix='a',expiresAt=Date.now()+5*60*1000)=>({
  ok:true,
  data:{
    kind:'math',
    question:'7 + 5',
    prompt:'¿Cuánto es 7 + 5?',
    token:`qa221-${suffix}-${'x'.repeat(48)}`,
    expiresAt,
    refreshAfterSeconds:300
  }
});

async function stubCaptcha(page,handler){
  await page.route('**/api/v1/auth/captcha',async(route)=>{
    // The dev frontend may call a loopback API on a different origin.
    // Explicitly model the credentialed CORS response of that API; do not
    // relax the production browser's origin or CSP policy.
    const origin=route.request().headers()['origin'];
    const pageOrigin=new URL(route.request().frame().url()).origin;
    if(origin && origin!==pageOrigin)return route.abort();
    const fixture={
      fulfill:(options)=>route.fulfill({...options,headers:{...options.headers,
        ...(origin?{'access-control-allow-origin':origin,'access-control-allow-credentials':'true'}:{})}}),
    };
    await handler(fixture);
  });
}

async function expectNoHorizontalOverflow(page,label='viewport'){
  const metrics=await page.evaluate(()=>({
    htmlScroll:document.documentElement.scrollWidth,
    htmlClient:document.documentElement.clientWidth,
    bodyScroll:document.body?.scrollWidth||0,
    bodyClient:document.body?.clientWidth||0
  }));
  expect(metrics.htmlScroll,`${label}: documentElement overflow`).toBeLessThanOrEqual(metrics.htmlClient+1);
  expect(metrics.bodyScroll,`${label}: body overflow`).toBeLessThanOrEqual(metrics.bodyClient+1);
}

async function openLogin(page){
  await page.goto('/');
  await expect(page.locator('#loginForm')).toBeVisible();
  return{
    form:page.locator('#loginForm'),
    submit:page.locator('#btnLoginSubmit'),
    answer:page.locator('#login-captchaAnswer'),
    token:page.locator('[data-captcha-token]'),
    refresh:page.locator('[data-captcha-refresh]'),
    question:page.locator('[data-captcha-question]'),
    expiry:page.locator('[data-captcha-expiry]'),
    status:page.locator('[data-login-status]')
  };
}

test.describe('#221 CAPTCHA/login fail-closed and recovery',()=>{
  test('submit is disabled while delayed CAPTCHA has not produced a valid challenge',async({page})=>{
    let releaseChallenge;
    const responseGate=new Promise(resolve=>{releaseChallenge=resolve;});
    await stubCaptcha(page,async(route)=>{
      await responseGate;
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('delayed'))});
    });
    let ui;
    try{
      ui=await openLogin(page);
      await expect(ui.form).toHaveAttribute('data-captcha-ready','false');
      await expect(ui.answer).toBeDisabled();
      await expect(ui.submit).toBeDisabled();
      await expect(ui.question).toContainText('cargando');
    }finally{releaseChallenge();}
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await expect(ui.answer).toBeEnabled();
    await expect(ui.submit).toBeEnabled();
    await expect(ui.token).not.toHaveValue('');
  });


  test('background BCV refresh preserves the mounted anonymous login and challenge',async({page})=>{
    let releaseRate,rateRequested=false,attempts=0;
    const rateGate=new Promise(resolve=>{releaseRate=resolve;});
    const rate=987.65;
    await page.route('**/api/v1/currency/bcv',async(route)=>{
      rateRequested=true;
      await rateGate;
      const origin=route.request().headers()['origin'];
      await route.fulfill({status:200,contentType:'application/json',
        headers:origin?{'access-control-allow-origin':origin,'access-control-allow-credentials':'true'}:{},
        body:JSON.stringify({ok:true,data:{rate,source:'QA synthetic',updatedAt:new Date().toISOString()}})});
    });
    await stubCaptcha(page,async(route)=>{
      attempts++;
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('bcv-'+attempts))});
    });
    try{
      const ui=await openLogin(page);
      await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
      const originalForm=await ui.form.elementHandle();
      const token=await ui.token.inputValue();
      expect(token).not.toBe('');
      await expect.poll(()=>rateRequested).toBe(true);
      releaseRate();
      // Wait for the actual Store write, not an arbitrary delay.
      await page.waitForFunction((expectedRate)=>Object.keys(localStorage).some(key=>{
        if(!key.startsWith('contagest_ve_enterprise_v7_state:'))return false;
        try{return JSON.parse(localStorage.getItem(key))?.bcv?.rate===expectedRate;}catch{return false;}
      }),rate);
      const persistedRoute=await page.evaluate((expectedRate)=>{
        for(const key of Object.keys(localStorage)){
          if(!key.startsWith('contagest_ve_enterprise_v7_state:'))continue;
          try{const snapshot=JSON.parse(localStorage.getItem(key));if(snapshot?.bcv?.rate===expectedRate)return snapshot.route;}catch{}
        }
        return null;
      },rate);
      expect(persistedRoute).toBe('login');
      expect(await originalForm.evaluate(node=>node.isConnected&&node===document.getElementById('loginForm'))).toBe(true);
      await expect(ui.token).toHaveValue(token);
      await expect(ui.submit).toBeEnabled();
      expect(attempts).toBe(1);
      expect(await page.evaluate(()=>sessionStorage.getItem('cg_post_login_route'))).toBe('dashboard');
    }finally{releaseRate();}
  });

  test('infrastructure failure remains fail-closed and manual refresh recovers without page reload',async({page})=>{
    let attempts=0;
    await stubCaptcha(page,async(route)=>{
      attempts+=1;
      if(attempts===1){
        await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,error:'FUNCTION_INVOCATION_FAILED'})});
        return;
      }
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('recovered'))});
    });
    const ui=await openLogin(page);
    await expect(ui.question).toContainText('No se pudo cargar el reto');
    await expect(ui.status).toContainText('servicio de verificación no está disponible');
    await expect(ui.form).toHaveAttribute('data-captcha-ready','false');
    await expect(ui.answer).toBeDisabled();
    await expect(ui.submit).toBeDisabled();
    const hrefBefore=page.url();
    await ui.refresh.click();
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await expect(ui.question).toContainText('7 + 5');
    await expect(ui.submit).toBeEnabled();
    expect(page.url()).toBe(hrefBefore);
    expect(attempts).toBe(2);
  });

  test('a loaded challenge expires fail-closed, clears its token and refreshes safely',async({page})=>{
    let attempts=0;
    await stubCaptcha(page,async(route)=>{
      attempts+=1;
      const payload=attempts===1?challenge('short',Date.now()+1200):challenge('fresh');
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)});
    });
    const ui=await openLogin(page);
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await expect(ui.token).not.toHaveValue('');
    await expect(ui.status).toContainText('La verificación expiró',{timeout:4000});
    await expect(ui.form).toHaveAttribute('data-captcha-ready','false');
    await expect(ui.token).toHaveValue('');
    await expect(ui.answer).toBeDisabled();
    await expect(ui.submit).toBeDisabled();
    await expect(ui.expiry).toContainText('Reto expirado');
    const hrefBefore=page.url();
    await ui.refresh.click();
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await expect(ui.submit).toBeEnabled();
    await expect(ui.token).not.toHaveValue('');
    expect(page.url()).toBe(hrefBefore);
    expect(attempts).toBe(2);
  });

  test('an already expired challenge from the server never becomes usable',async({page})=>{
    await stubCaptcha(page,async(route)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('expired',Date.now()-1000))}));
    const ui=await openLogin(page);
    await expect(ui.question).toContainText('No se pudo cargar el reto');
    await expect(ui.status).toContainText('ya expiró');
    await expect(ui.form).toHaveAttribute('data-captcha-ready','false');
    await expect(ui.token).toHaveValue('');
    await expect(ui.answer).toBeDisabled();
    await expect(ui.submit).toBeDisabled();
  });

  test('manual challenge refresh clears the previous token immediately',async({page})=>{
    let attempts=0,releaseSecond;
    const secondGate=new Promise(resolve=>{releaseSecond=resolve;});
    await stubCaptcha(page,async(route)=>{
      attempts++;
      if(attempts===2)await secondGate;
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('attempt-'+attempts))});
    });
    const ui=await openLogin(page);
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await expect(ui.token).not.toHaveValue('');
    try{
      await ui.refresh.click();
      await expect(ui.form).toHaveAttribute('data-captcha-ready','false');
      await expect(ui.token).toHaveValue('');
      await expect(ui.submit).toBeDisabled();
    }finally{releaseSecond();}
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await expect(ui.token).toHaveValue(/qa221-attempt-2-/);
    expect(attempts).toBe(2);
  });

  test('a challenge event belonging to a detached login form cannot invalidate the current challenge',async({page})=>{
    await stubCaptcha(page,async(route)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('current'))}));
    const ui=await openLogin(page);
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    const before=await ui.form.getAttribute('data-captcha-expires-at');
    const originalToken=await ui.token.inputValue();
    await page.evaluate(()=>{
      const detached=document.createElement('form');
      detached.id='loginForm';
      window.dispatchEvent(new CustomEvent('cg:captcha-challenge',{detail:{form:detached,expiresAt:Date.now()-1000}}));
    });
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await expect(ui.form).toHaveAttribute('data-captcha-expires-at',before);
    await expect(ui.token).toHaveValue(originalToken);
    await expect(ui.submit).toBeEnabled();
  });

  test('submit is blocked when the signed CAPTCHA token is missing',async({page})=>{
    await stubCaptcha(page,async(route)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('submit'))}));
    const ui=await openLogin(page);
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await page.locator('#login-tenantRif').fill('J-12345678-9');
    await page.locator('#login-email').fill('qa221@example.test');
    await page.locator('#login-password').fill('not-a-real-password');
    await ui.answer.fill('12');
    await ui.token.evaluate((node)=>{node.value='';});
    await ui.submit.click();
    await expect(ui.status).toContainText('verificación humana válida');
    await expect(ui.form).toHaveAttribute('data-captcha-ready','false');
    await expect(ui.submit).toBeDisabled();
  });
});

test.describe('#221 CAPTCHA/login responsive regression',()=>{
  const viewports=[
    [360,640],[390,844],[430,932],[768,1024],[1366,768]
  ];
  for(const [width,height] of viewports){
    test(`${width}x${height} has no global horizontal overflow or CAPTCHA overlap`,async({page})=>{
      await page.setViewportSize({width,height});
      await stubCaptcha(page,async(route)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge(`${width}x${height}`))}));
      const ui=await openLogin(page);
      await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
      await expect(page.locator('[data-captcha-box]')).toBeVisible();
      await expect(page.locator('#btnLoginSubmit')).toBeVisible();
      await expectNoHorizontalOverflow(page,`${width}x${height}`);
      if(width<=430){
        const refreshBox=await ui.refresh.boundingBox();
        expect(refreshBox,`${width}x${height}: CAPTCHA refresh target missing`).not.toBeNull();
        expect(refreshBox.width,`${width}x${height}: CAPTCHA refresh width`).toBeGreaterThanOrEqual(44);
        expect(refreshBox.height,`${width}x${height}: CAPTCHA refresh height`).toBeGreaterThanOrEqual(44);
      }
    });
  }

  for(const zoom of [1.25,1.5,2]){
    test(`CSS layout zoom ${Math.round(zoom*100)}% remains horizontally contained`,async({page})=>{
      await page.setViewportSize({width:1366,height:768});
      await stubCaptcha(page,async(route)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge(`zoom-${zoom}`))}));
      const ui=await openLogin(page);
      await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
      await page.evaluate((factor)=>{document.documentElement.style.zoom=String(factor);},zoom);
      await expectNoHorizontalOverflow(page,`zoom-${zoom}`);
      await expect(page.locator('[data-captcha-box]')).toBeVisible();
    });
  }

  test('orientation resize keeps CAPTCHA and submit usable',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await stubCaptcha(page,async(route)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(challenge('orientation'))}));
    const ui=await openLogin(page);
    await expect(ui.form).toHaveAttribute('data-captcha-ready','true');
    await page.setViewportSize({width:844,height:390});
    await expectNoHorizontalOverflow(page,'landscape');
    await expect(page.locator('[data-captcha-box]')).toBeVisible();
    await page.setViewportSize({width:390,height:844});
    await expectNoHorizontalOverflow(page,'portrait-restored');
    await expect(ui.submit).toBeEnabled();
  });
});

const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const base=process.env.ADAM_TEST_URL||'http://127.0.0.1:60731';
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname));assert(process.env.ADAM_REVIEW_EMAIL && process.env.ADAM_REVIEW_PASSWORD,'Run through WordReviewChecks --database --browser');
const fixture=JSON.parse(process.env.ADAM_REVIEW_WORDS||'[]');
const vocabulary=JSON.parse(fs.readFileSync(path.resolve('IronLanguage.Web/Data/wordle/words.json'),'utf8')).answers;
const normalize=value=>value.normalize('NFD').replace(/\u0301/g,'').replace(/æ/g,'ӕ').replace(/Æ/g,'Ӕ').normalize('NFC').toLowerCase();
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH,headless:true} : {channel:'msedge',headless:true}),out=path.resolve('.run-local/repetition-qa');fs.mkdirSync(out,{recursive:true});const errors=[];
 try{
  const context=await browser.newContext({timezoneId:'Europe/Moscow'});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base + '/account/login');
  await page.locator('#Email').fill(process.env.ADAM_REVIEW_EMAIL);
  await page.locator('#Password').fill(process.env.ADAM_REVIEW_PASSWORD);
  await page.locator('form button[type="submit"]').filter({ hasText: 'Войти' }).click();
  await page.waitForURL(url => url.pathname === '/');
  const idle=(target=page)=>target.waitForFunction(()=>document.getElementById('spaced-review')?.getAttribute('aria-busy')==='false');
  const wordsIdle=()=>page.waitForFunction(()=>document.getElementById('words-results')?.getAttribute('aria-busy')==='false');
  const api=(route,body,method='POST')=>page.evaluate(async({route,body,method})=>AdamApi(route,{method,body:JSON.stringify(body)}),{route,body,method});
  const snapshot=()=>page.evaluate(()=>AdamApi('/word-review/session'));
  const protectedStart = async target => {
   await target.locator('#review-begin').press('Enter');
   if (await target.locator('#review-replace').isVisible()) {
    assert(await target.locator('#review-cancel').evaluate(x=>x===document.activeElement));
    await target.locator('#review-confirm').press('Enter');
   }
   await idle(target);
  };
  for(const width of[1440,768,390,320]){
   await page.setViewportSize({width,height:900});await page.goto(`${base}/vocabulary`);
   await page.waitForSelector('#words-plan[data-loaded=true]');
   const schedule=await page.locator('#words-plan').innerText();
   assert.match(schedule,/Пора повторить/);
   assert.equal(await page.locator('.words-row').count(),0);
   assert.equal(await page.locator('.words-week-chart li').count(),7);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.screenshot({path:path.join(out,`overview-${width}.png`),fullPage:true});
   await page.locator('.words-home-links a[href="/vocabulary/all"]').focus();await page.keyboard.press('Enter');await wordsIdle();
   assert.equal(await page.locator('#words-plan').innerText(),schedule);
   assert.equal(await page.locator('#words-plan-link').getAttribute('href'),'/word-practice');
   assert(await page.locator('#words-counts, .words-row').evaluateAll(nodes =>
     nodes.every(el => el.scrollWidth <= el.clientWidth + 1)), 'Tabs and actions fit at ' + width);
   assert.equal(await page.locator('.words-row').count(),30);assert.equal(await page.locator('.words-tab').count(),3);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  const recall = page.locator('#words-recall');
  const translations = page.locator('.words-row-translation');
  const answers = await translations.allTextContents();
  assert(answers.every(Boolean));
  await recall.press('Enter');
  const covers = page.locator('.words-reveal');
  assert.equal(await covers.count(), answers.length);
  assert.equal(await covers.first().getAttribute('aria-expanded'), 'false');
  await covers.first().press('Space');
  assert.equal(await covers.first().innerText(), answers[0]);
  assert.equal(await page.locator('.words-reveal[aria-expanded=true]').count(), 1);
  await covers.first().press('Enter');
  assert.equal(await covers.first().getAttribute('aria-expanded'), 'false');
  await recall.click();
  assert.deepEqual(await translations.allTextContents(), answers);
  await page.goto(base + '/vocabulary?sort=recent');await wordsIdle();await page.evaluate(()=>window.__navigationProbe='stable');
  await page.locator('.words-tab').filter({hasText:'Выучено'}).click();await wordsIdle();assert.equal(await page.evaluate(()=>window.__navigationProbe),'stable');
  await page.goBack();await wordsIdle();assert.match(await page.locator('.words-tab[aria-current=page]').innerText(),/Все/);assert.equal(await page.evaluate(()=>window.__navigationProbe),'stable');
  await page.locator('.words-page-link').filter({hasText:'Далее'}).click();await wordsIdle();assert.equal(new URL(page.url()).searchParams.get('page'),'2');assert.equal(await page.evaluate(()=>window.__navigationProbe),'stable');
  await page.locator('#words-sort-menu summary').click();await page.getByRole('menuitemradio',{name:'По алфавиту',exact:true}).click();await wordsIdle();
  assert.equal(new URL(page.url()).searchParams.get('sort'),'alphabet');assert.equal(await page.evaluate(()=>window.__navigationProbe),'stable');
  assert.equal(await page.evaluate(()=>AdamWordText('ТÆМǼН')),'тӕмӕн');
  await page.locator('.words-delete').first().click();assert(await page.locator('#words-remove-dialog').isVisible());await page.keyboard.press('Escape');assert.equal(await page.locator('.words-menu').count(),0);
  await page.goto(base + '/vocabulary?status=learning&sort=recent');await wordsIdle();await page.setViewportSize({width:818,height:668});await page.screenshot({path:path.join(out,'learning-tablet.png')});
  await page.locator('#words-search input[name=search]').fill('неттакогослова');await page.locator('.words-search-submit').click();await wordsIdle();assert.match(await page.locator('.words-empty h2').innerText(),/Ничего не найдено/);assert.equal(await page.locator('#words-pagination').textContent(),'');
  await page.locator('.words-empty a').click();await wordsIdle();
  assert.equal(new URL(page.url()).searchParams.get('sort'), 'recent');
  assert.equal(new URL(page.url()).searchParams.get('status'), 'learning');
  assert.equal(await page.locator('#words-query').inputValue(), '');
  await page.goto(base + '/word-practice');await idle();assert.equal(await page.locator('#review-points').count(),0);
  assert.equal((await page.request.post(`${base}/api/v1/word-review/sessions`,{data:{mode:'due'}})).status(),400);
  const guest=await browser.newContext();assert.equal((await guest.request.get(`${base}/api/v1/word-review/session`)).status(),401);await guest.close();
  // Two pages saw the same lesson. Starting on one must not let the other
  // silently replace it, even if its confirmation was already open.
  const stale=await context.newPage();
  await stale.goto(base+'/word-practice');await idle(stale);
  await stale.locator('input[value=mixed]').check();
  if (await stale.locator('#review-resume').isVisible()) await stale.locator('#review-begin').click();
  await page.bringToFront();
  await page.locator('input[name=mode][value=new]').check();
  assert.match(await page.locator('#review-start-note').innerText(),/часть слов/);
  await protectedStart(page);const front=await snapshot();
  await stale.bringToFront();
  if (await stale.locator('#review-replace').isVisible()) await stale.locator('#review-confirm').click();
  else await stale.locator('#review-begin').click();
  await idle(stale);
  assert.match(await stale.locator('#review-status').innerText(),/изменилось/);
  assert.equal((await snapshot()).id,front.id);
  await stale.locator('#review-begin').press('Enter');
  await stale.keyboard.press('Escape');
  assert.equal(await stale.locator('#review-replace').isVisible(),false);
  assert(await stale.locator('#review-begin').evaluate(x=>x===document.activeElement));
  assert.equal((await snapshot()).id,front.id);
  await stale.locator('#review-resume').press('Enter');await idle(stale);
  assert(await stale.locator('#review-flip').isVisible());
  await page.bringToFront();
  assert.equal(front.card.kind,'cards');assert.equal(front.card.translation,null);assert.deepEqual(front.card.options,[]);
  await page.setViewportSize({width:1440,height:1000});const bounds=await page.locator('#review-flip').boundingBox(),stage=await page.locator('.review-stage').boundingBox();assert(bounds.width<=440&&stage.width>bounds.width*1.5);
  await page.screenshot({path:path.join(out,'card-front-wide.png'),fullPage:true});
  // Pause each half of the real animation, inspect the midpoint and then finish it.
  await page.evaluate(()=>{const inner=document.querySelector('.review-flip-inner'),native=inner.animate.bind(inner);window.__flip=[];inner.animate=(frames,options)=>{const animation=native(frames,options);animation.pause();window.__flip.push({animation,duration:options.duration});return animation;};});
  await page.locator('#review-flip').focus();await page.keyboard.press('Space');await page.waitForFunction(()=>window.__flip.length===1);
  await page.evaluate(async()=>{window.__flip[0].animation.currentTime=70;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
  assert(Math.abs(await page.locator('.review-flip-inner').evaluate(x=>new DOMMatrix(getComputedStyle(x).transform).m11))<.995);
  assert.equal(await page.locator('.review-front').evaluate(x=>getComputedStyle(x).display),'flex');assert.equal(await page.locator('.review-back').evaluate(x=>getComputedStyle(x).display),'none');
  assert.notEqual(await page.locator('.review-flip-inner').evaluate(x=>getComputedStyle(x).transform),'none');
  await page.screenshot({path:path.join(out,'flip-front-half.png'),clip:bounds,animations:'allow'});
  await page.evaluate(()=>window.__flip[0].animation.finish());await page.waitForFunction(()=>window.__flip.length===2);await page.evaluate(async()=>{window.__flip[1].animation.currentTime=85;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
  assert(Math.abs(await page.locator('.review-flip-inner').evaluate(x=>new DOMMatrix(getComputedStyle(x).transform).m11))<.995);
  assert.equal(await page.locator('.review-front').evaluate(x=>getComputedStyle(x).display),'none');assert.equal(await page.locator('.review-back').evaluate(x=>getComputedStyle(x).display),'flex');
  assert.equal(await page.locator('.review-card-controls').evaluate(x=>getComputedStyle(x).opacity),'0');
  await page.screenshot({path:path.join(out,'flip-back-half.png'),clip:bounds});
  await page.evaluate(()=>window.__flip[1].animation.finish());await idle();await page.waitForFunction(()=>document.activeElement.id==='review-known');
  assert.deepEqual(await page.evaluate(()=>window.__flip.map(x=>x.duration)),[140,170]);assert.equal((await page.locator('#review-flip').boundingBox()).height,bounds.height);
  await page.evaluate(()=>delete document.querySelector('.review-flip-inner').animate);await page.screenshot({path:path.join(out,'card-back-wide.png'),fullPage:true});
  await page.locator('#review-known').click();await idle();assert.equal(await page.locator('#review-feedback').textContent(),'');assert((await snapshot()).index===1);
  const progress = page.locator('#review-word-progress');
  assert(await progress.evaluate(bar => bar.max > 0 && bar.value >= 0 && bar.value <= bar.max));
  const mastered=await(await page.request.get(`${base}/api/v1/word-review/words?status=mastered&search=${encodeURIComponent(front.card.prompt)}`)).json();assert(mastered.items.some(x=>x.wordId===front.card.wordId));
  await page.reload();await idle();await page.locator('#review-resume').click();await idle();await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
  await page.screenshot({path:path.join(out,'card-front-mobile.png'),fullPage:true});
  const unfamiliar=await snapshot();
  await page.locator('#review-reveal').click();await idle();await page.locator('#review-unknown').click();await idle();
  for(let step=0;step<3;step++){
   const intervening=await snapshot();
   assert.notEqual(intervening.card.wordId,unfamiliar.card.wordId);
   await page.locator('#review-reveal').click();await idle();await page.locator('#review-known').click();await idle();
  }
  const practice=await snapshot();assert.equal(practice.card.wordId,unfamiliar.card.wordId);assert.equal(practice.card.kind,'choice');assert.equal(practice.result,null);assert.equal(practice.errors,0);assert(await page.locator('#review-check-form').isVisible());
  assert.equal(practice.card.reason,'initial-practice');
  assert.match(await page.locator('#review-choice-days').innerText(),/после знакомства/);
  const source=vocabulary.find(x=>normalize(x.word)===normalize(practice.card.prompt));assert(source);
  const correct=practice.card.options.find(x=>normalize(x)===normalize(source.russian));assert(correct);
  const wrongIndex=practice.card.options.findIndex(x=>x!==correct);
  const checkTop=()=>page.locator('#review-check, #review-next').filter({visible:true}).evaluate(x=>x.getBoundingClientRect().top+scrollY);
  await page.setViewportSize({width:888,height:674});
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await page.locator('#review-test-direction').textContent(),'осетинский → русский');
  const wrongTile=page.locator('#review-options label').nth(wrongIndex);
  const tile=await wrongTile.boundingBox();
  await page.mouse.move(tile.x+tile.width/2,tile.y+tile.height/2);await page.mouse.down();
  await page.waitForFunction(index=>getComputedStyle(document.querySelectorAll('#review-options label')[index]).transform!=='none',wrongIndex);
  await page.mouse.up();
  assert(await wrongTile.evaluate(tile=>tile.getAnimations().some(animation=>animation.effect?.getKeyframes().length===4)), 'A short tap animates after release');
  const choiceTop=await checkTop();
  await page.locator('#review-check').click();await idle();assert.equal((await snapshot()).result?.correct,false);
  assert(Math.abs(await checkTop()-choiceTop)<1);
  assert(await page.locator('#review-feedback').isVisible());
  assert.match(await page.locator('#review-feedback').innerText(),/Ошибка.*Повтори перевод на русский.*\d\d:\d\d/);
  const schedule = page.locator('#review-schedule');
  await schedule.locator('summary').press('Enter');
  assert.match(await schedule.innerText(),/4 часа.*12 часов/);
  assert(await page.locator('#review-pairs-schedule').isHidden());
  assert.equal(await wrongTile.getAttribute('data-outcome'),'incorrect');
  assert.equal(normalize((await page.locator('#review-options [data-outcome=correct] span').first().textContent())),normalize(correct));
  await page.reload();await idle();await page.locator('#review-resume').click();await idle();
  assert.equal(await wrongTile.getAttribute('data-outcome'),'incorrect');
  assert(await schedule.isVisible() && !await schedule.evaluate(el=>el.open));
  await page.screenshot({path:path.join(out,'choice-feedback.png'),fullPage:true});
  await page.locator('#review-settings-open').click();await idle();assert.equal(await page.locator('input[name=format]').count(),0);await page.keyboard.press('Escape');
  const round=await api('/word-review/sessions',{mode:'due'});assert.equal(round.card.kind,'pairs');assert(round.card.pairs.every(x=>x.expected===null));
  await stale.locator('#review-reveal').click();await idle(stale);
  assert.match(await stale.locator('#review-status').innerText(),/изменилось/);
  assert(await stale.locator('#review-resume').isVisible());
  assert.equal((await snapshot()).id,round.id);
  await stale.close();await page.bringToFront();
  await page.setViewportSize({width:487,height:674});
  await page.reload();await idle();await page.locator('#review-resume').click();await idle();assert(await page.locator('#review-pairs').isVisible());
  await page.setViewportSize({width:320,height:568});
  await page.evaluate(()=>scrollTo(0,0));
  assert(await schedule.isHidden());
  const buttons = await page.locator('#review-pairs-check, #review-skip').evaluateAll(nodes=>nodes.map(x=>x.getBoundingClientRect().bottom));
  const nav = await page.locator('.mobile-bottom-nav').boundingBox();
  assert(buttons.every(bottom=>bottom<=nav.y), 'Both matching actions fit a short phone before scrolling');
  await page.setViewportSize({width:487,height:674});
  await page.evaluate(()=>scrollTo(0,0));
  const skipBox=await page.locator('#review-skip').boundingBox(),navBox=await page.locator('.mobile-bottom-nav').boundingBox();
  assert(skipBox.y+skipBox.height<=navBox.y, 'Pair board and actions fit above mobile navigation');
  const mapping=round.card.pairs.map(pair=>{const word=fixture.find(x=>x.id===pair.wordId);assert(word);const answer=round.card.direction.startsWith('Русский')?word.ossetian:word.russian;return round.card.options.findIndex(x=>normalize(x)===normalize(answer));});
  for(let index=0;index<mapping.length;index++){
   const left=page.locator(`#review-pairs [data-left="${index}"]`),right=page.locator(`#review-pairs [data-right="${mapping[index]}"]`);
   if(index===0){const a=await left.boundingBox(),b=await right.boundingBox();await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});await page.mouse.up();}
   else if(index===1){await left.focus();await page.keyboard.press('Enter');await right.focus();await page.keyboard.press('Enter');}
   else{await left.click();await right.click();}
   assert.equal(await page.evaluate(i=>AdamReviewPairs.indices()[i],index),mapping[index],`Connection for pair ${index+1}`);
  }
  assert.equal(await page.locator('#review-pairs-board .game-thread').count(),mapping.length);
  const pairsTop=await page.locator('#review-pairs-check').evaluate(x=>x.getBoundingClientRect().top+scrollY);
  await page.locator('#review-pairs-check').click();await idle();
  await page.locator('#review-pairs .review-pair-sweep').first().waitFor({state:'attached'});
  assert((await snapshot()).result?.correct,JSON.stringify({session:await snapshot(),status:await page.locator("#review-status").textContent()}));
  assert(Math.abs(await checkTop()-pairsTop)<1);
  assert.match(await page.locator('#review-feedback').innerText(),/Ближайший повтор в группе/);
  await page.screenshot({path:path.join(out,'matching-mobile.png'),fullPage:true});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(out,'matching-wide.png'),fullPage:true});
  await api('/word-review/settings',{directInput:true},'PUT');const typed=await api('/word-review/sessions',{mode:'due'});assert.equal(typed.card.kind,'input');
  await page.reload();await idle();await page.locator('#review-resume').click();await idle();await page.setViewportSize({width:390,height:674});
  await page.locator('#review-input').fill('неверный ответ');const typedTop=await checkTop();
  // Lose a request before delivery, then a response after the server committed.
  // Refresh must only read the session, keeping an unsent draft or restoring the result.
  const endpoint=base+'/api/v1/word-review/sessions/'+typed.id;
  let submissions=0;
  const countPost=req=>{if(req.url()===endpoint && req.method()==='POST') submissions++;};
  page.on('request',countPost);
  for (const delivered of [false,true]) {
   await page.route(endpoint,async route=>{
    if (delivered) assert((await route.fetch()).ok());
    await route.abort('failed');
   },{times:1});
   await page.locator('#review-input').press('Enter');await idle();
   assert.match(await page.locator('#review-status').innerText(),/ответ сервера/);
   assert(await page.locator('#review-retry').isVisible());
   await Promise.all([
    page.waitForRequest(req=>req.url()===base+'/api/v1/word-review/session' && req.method()==='GET'),
    page.locator('#review-retry').press('Enter')
   ]);
   await idle();
   assert.equal(submissions,delivered?2:1);
   assert.equal(await page.locator('#review-input').inputValue(),'неверный ответ');
   assert.equal(await page.locator('#review-next').isVisible(),delivered);
  }
  page.off('request',countPost);
  assert.equal((await snapshot()).errors,1);
  assert.match(await page.locator('#review-input-answer').innerText(),/Правильный ответ/);
  assert(Math.abs(await checkTop()-typedTop)<1);
  await page.screenshot({path:path.join(out,'input-error-mobile.png'),fullPage:true});await page.setViewportSize({width:320,height:700});await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.evaluate(()=>document.documentElement.style.fontSize='');
  await page.locator('#review-exit').click();await idle();assert.equal((await snapshot()).card,null);assert.match(await page.locator('#review-finish-plan').innerText(),/Пора повторить/);assert(!/Очки/.test(await page.locator('#review-totals').textContent()));await page.screenshot({path:path.join(out,'finish-mobile.png'),fullPage:true});
  await page.locator('#review-again').press('Enter');await idle();
  assert(await page.locator('#review-begin').isEnabled());
  await page.locator('input[value=mixed]').check();
  await protectedStart(page);
  const mixed=await snapshot();assert.equal(mixed.mode,'mixed');assert(mixed.card);
  await page.reload();await idle();
  await page.locator('input[value=due]').check();
  await protectedStart(page);
  const replacement=await snapshot();assert.equal(replacement.mode,'due');assert.notEqual(replacement.id,mixed.id);

  // Deterministic clock boundary: UTC+3 is almost midnight. Only the counts
  // are supplied by the test. No new lesson is created on this page.
  const clockPage = await context.newPage();
  const clock = { total:0, new:0, due:0, nextDue:null, serverNow:'2026-04-04T20:55:00Z' };
  await clockPage.route('**/api/v1/word-review/summary', route => route.fulfill({ json:clock }));
  await clockPage.route('**/api/v1/word-review/session', route => route.fulfill({ status:204 }));
  await clockPage.goto(base+'/word-practice');await idle(clockPage);
  assert(!await clockPage.locator('#review-begin').isVisible());
  assert.equal(await clockPage.locator('#review-add-words').getAttribute('href'),'/vocabulary/available');
  clock.total=1;clock.nextDue='2026-04-04T21:00:01Z';
  await clockPage.reload();await idle(clockPage);
  assert.match(await clockPage.locator('#review-start-note').innerText(),/завтра.+00:01/);
  clock.due=1;clock.nextDue=null;
  await clockPage.reload();await idle(clockPage);
  assert(await clockPage.locator('input[value=due]').isChecked());
  assert(await clockPage.locator('#review-begin').isEnabled());
  await clockPage.close();
  const guestPage = await browser.newPage();
  await guestPage.goto(base + '/word-practice');
  assert.equal(new URL(guestPage.url()).pathname, '/account/login');
  await guestPage.close();
  await page.bringToFront();
  await page.goto(`${base}/vocabulary`);
  const masteredBefore=Number(await page.locator('.words-week-total').textContent());
  await page.locator('.words-home-links a[href="/vocabulary/available"]').click();
  await page.waitForSelector('.words-topic-card');await page.screenshot({path:path.join(out,'topics-mobile.png'),fullPage:true});
  const topics=await (await page.request.get(`${base}/api/v1/word-review/topics`)).json();
  const levels=JSON.parse(fs.readFileSync('IronLanguage.Web/Data/crosswords/levels.json','utf8'));
  const topic=topics.find(item=>item.id===1);assert(topic);
  const previous=levels.filter(item=>item.id===topic.id).sort((a,b)=>b.version-a.version)[0].words.length;
  const [known,unknown]=topic.words.slice(previous);assert(known&&unknown);
  for(const word of topic.words.slice(0,previous))await api(`/word-review/topics/${topic.id}/words/${word.senseId}/rating`,{known:false});
  await page.reload();
  const topicTile=page.locator(`.words-topic-card[href$="?topic=${topic.id}"]`);
  assert.match(await topicTile.innerText(),/Карточки/);
  await topicTile.click();
  await page.waitForSelector('#topic-reveal');
  assert.equal(await page.locator('#topic-position').textContent(),`1 из ${topic.words.length-previous}`);
  assert.equal(await page.locator('#topic-translation').textContent(),'');
  const topicFlip = page.locator('#topic-flip');
  await topicFlip.evaluate(button => {
    const inner = button.querySelector('.topic-card-inner');
    const card = button.getBoundingClientRect();
    const turn = inner.animate([{transform:'rotateY(0)'},{transform:'rotateY(180deg)'}], {duration:100,fill:'both'});
    turn.pause();
    for (const t of [20, 40, 60, 80]) {
      turn.currentTime = t;
      const frame = inner.getBoundingClientRect();
      if (frame.top < card.top - 1 || frame.bottom > card.bottom + 1)
        throw new Error('Переворот карточки перекрывает соседние элементы');
    }
    turn.cancel();
  });
  await topicFlip.press('Space');
  assert.equal(await topicFlip.getAttribute('aria-pressed'), 'true');
  if (!await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    await page.waitForFunction(() => {
      const inner = document.querySelector('.topic-card-inner');
      return new DOMMatrix(getComputedStyle(inner).transform).m11 < -.99;
    });
  }
  assert.equal(normalize(await page.locator('#topic-translation').textContent()),normalize(known.russian));
  assert.equal(normalize(await page.locator('#topic-original').textContent()), normalize(known.ossetian));
  assert.equal(await topicFlip.getAttribute('aria-describedby'), 'topic-original topic-translation');
  await page.screenshot({path:path.join(out,'topic-mobile.png'),fullPage:true});
  await topicFlip.press('Space');
  assert(await page.locator('#topic-known').isHidden());
  assert(await page.locator('#topic-reveal').isVisible());
  await page.locator('#topic-reveal').click();
  await page.locator('#topic-known').click();
  await page.locator('#topic-reveal').click();
  assert.equal(await page.locator('#topic-progress').evaluate(bar => bar.max), topic.words.length - previous);
  assert.equal(normalize(await page.locator('#topic-prompt').textContent()),normalize(unknown.ossetian));
  await page.locator('#topic-unknown').click();
  await page.waitForFunction(()=>!document.getElementById('topic-unknown').disabled);
  await api(`/word-review/topics/${topic.id}/words/${known.senseId}/rating`,{known:false});
  const saved=async (word,status)=> (await (await page.request.get(`${base}/api/v1/word-review/words?status=${status}&search=${encodeURIComponent(word.ossetian)}`)).json()).items;
  assert((await saved(known,'mastered')).some(word=>normalize(word.russian)===normalize(known.russian)));
  assert((await saved(unknown,'learning')).some(word=>normalize(word.russian)===normalize(unknown.russian)));
  await page.goto(`${base}/vocabulary`);
  assert.equal(Number(await page.locator('.words-week-total').textContent()),masteredBefore+1);
  await page.locator('.words-home-links a[href="/vocabulary/all"]').click();await wordsIdle();const before=await page.locator('.words-row').first().getAttribute('data-word-id');await page.locator('.words-delete').first().click();await page.locator('#words-remove-confirm').click();await wordsIdle();await page.waitForFunction(()=>document.getElementById('words-status').textContent.includes('\u0443\u0434\u0430\u043b\u0435\u043d\u043e'),null,{polling:100});assert.notEqual(await page.locator('.words-row').first().getAttribute('data-word-id'),before);
  let unexpectedDeletes = 0;
  page.on('request', request => { if (request.method() === 'DELETE') unexpectedDeletes++; });
  const retained = await page.locator('.words-row').first().getAttribute('data-word-id');
  await page.locator('.words-delete').first().click();
  await page.keyboard.press('Escape');
  await page.locator('#words-remove-dialog').waitFor({state:'hidden'});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(unexpectedDeletes, 0);
  assert.equal(await page.locator('.words-row').first().getAttribute('data-word-id'), retained);
  assert.deepEqual(errors,[]);console.log('Review UX passed: 4 widths, protected starts across tabs, all three modes, local schedule, empty queue, AJAX filters/sort/pages/history, initial diagnosis, smooth flip midpoints, known/unknown branching, integrated pairs with mouse and keyboard, typed checks, no score counters, themes, CSRF and guest route.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

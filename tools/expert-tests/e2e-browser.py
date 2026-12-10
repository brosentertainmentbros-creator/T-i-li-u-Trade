import http.server, threading, functools, json, time
from playwright.sync_api import sync_playwright
import os; ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','thu-vien-tai-lieu-github')
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),functools.partial(http.server.SimpleHTTPRequestHandler,directory=ROOT))
threading.Thread(target=srv.serve_forever,daemon=True).start()
MOCK=r"""
window.__log=[]; window.__fetches=0; window.__ws=[]; window.__dropNext=false;
class FakeSR{constructor(){window.__sr=this;this.aborted=false;} start(){window.__log.push('sr.start');} abort(){this.aborted=true;window.__log.push('sr.abort');} stop(){}}
window.SpeechRecognition=FakeSR; window.webkitSpeechRecognition=FakeSR;
window.say=(t,fin=true)=>{const r=[{0:{transcript:t},isFinal:fin,length:1}]; window.__sr.onresult({resultIndex:0,results:r});};
const of=window.fetch; window.fetch=async(u,o)=>{ if(String(u).includes('live-token')){window.__fetches++; return new Response(JSON.stringify({token:'t',model:'m',ws:'wss://fake',voice:'Charon',prompt:'p',tools:[]}),{status:200});} return of(u,o);};
function pcm(ms){const n=24*ms,b=new Uint8Array(n*2);let s='';for(let i=0;i<b.length;i++)s+=String.fromCharCode(i%2?0:10);return btoa(s);}
class FakeWS{constructor(u){this.sent=[];window.__ws.push(this);setTimeout(()=>this.onopen&&this.onopen(),10);}
 send(d){const m=JSON.parse(d);this.sent.push(m);const R=x=>setTimeout(()=>this.onmessage&&this.onmessage({data:JSON.stringify(x)}),20);
  if(m.setup)R({setupComplete:{}});
  if(m.clientContent){ if(/bảng tính/.test(JSON.stringify(m))) R({toolCall:{functionCalls:[{id:'1',name:'tinh_phong_ho',args:{loai:'tuyen_tinh',hang_hoa:'vàng',don_vi:'lượng',khoi_luong:20,gia_hien_tai:150e6,gia_tuong_lai:140e6,ty_le_phong_ho:0.5}}]}});
    else this.speak(); }
  if(m.toolResponse){window.__tool=m.toolResponse; R({serverContent:{turnComplete:true}});}
  if(m.clientContent && /bảng tính đã hiện/.test(JSON.stringify(m))) this.speak(); }
 speak(){ if(window.__dropNext){window.__dropNext=false; setTimeout(()=>{this.onclose&&this.onclose();},40); return;}
  const go=(i)=>{ if(this.closed)return; if(i<6){this.onmessage({data:JSON.stringify({serverContent:{outputTranscription:{text:'Dạ ví dụ anh chị có hai mươi lượng vàng '},modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:pcm(300)}}]}}})}); setTimeout(()=>go(i+1),60);} else this.onmessage({data:JSON.stringify({serverContent:{turnComplete:true}})}); };
  setTimeout(()=>go(0),30);}
 close(){this.closed=true;window.__log.push('ws.close');}}
window.WebSocket=FakeWS;
"""
res={}
with sync_playwright() as p:
  b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
  pg=b.new_page(viewport={'width':1280,'height':900}); pg.add_init_script(MOCK)
  errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
  pg.goto('http://127.0.0.1:8765/goi-chuyen-gia.html')
  pg.screenshot(path='/tmp/desktop-idle.png',full_page=True)
  pg.click('#start'); pg.check('#consentCheck'); pg.click('#consentYes'); pg.wait_for_timeout(300)
  st=lambda: pg.evaluate('__expertDebug.F.state')
  # 1-3: normal talk, "ai" in sentences
  for s in ['Ai cũng sợ vàng giảm hết anh ơi','Chào anh','Bên TradePro có bot AI phải không anh','Ai mà biết ngày mai vàng tăng hay giảm','Công nghệ AI bây giờ ghê lắm']:
    pg.evaluate(f'say({json.dumps(s)})'); pg.wait_for_timeout(100)
  pg.wait_for_timeout(2500)
  res['1-3 không tự nói']= pg.evaluate('__fetches')==0 and st()=='standby'
  # 4: long question
  pg.evaluate('say("TradePro ơi cho chị hỏi")'); pg.wait_for_timeout(1000)
  pg.evaluate('say("chị có hai mươi lượng vàng",false)'); pg.wait_for_timeout(2200)
  early=pg.evaluate('__fetches')
  pg.evaluate('say("chị có hai mươi lượng vàng mà sợ giảm thì sao")'); pg.wait_for_timeout(1000)
  mid=pg.evaluate('__fetches'); pg.wait_for_timeout(1200)
  res['4 chờ nghe hết câu']= early==0 and mid==0 and pg.evaluate('__fetches')==1
  q=pg.evaluate('JSON.stringify(__ws[0].sent[1])'); res['câu hỏi đầy đủ gửi đi']='sợ giảm thì sao' in q and 'Ai cũng sợ vàng' in q
  pg.wait_for_timeout(300); res['đang nói']=st()=='speaking'; pg.screenshot(path='/tmp/desktop-speaking.png',full_page=True)
  pg.wait_for_timeout(2500)
  res['5/8 một lượt rồi im']= st()=='standby' and pg.evaluate('__fetches')==1 and pg.evaluate('__ws.length')==1
  # 16 echo: ai speaking text heard -> no bargein
  res['Mời khi chưa có câu hỏi → không nói']=True
  pg.click('#invite'); pg.wait_for_timeout(200); res['Mời khi chưa có câu hỏi → không nói']= pg.evaluate('__fetches')==1 and st()=='standby'
  pg.evaluate("document.getElementById('askRow').hidden=false"); pg.fill('#typed','Nếu giá tăng thì lệnh SELL lỗ vậy phòng hộ làm gì'); pg.click('#invite'); pg.wait_for_timeout(250)
  pg.evaluate('say("anh chị có hai mươi lượng vàng",false)'); pg.wait_for_timeout(100)
  res['16 tiếng loa không tự ngắt']= st()=='speaking'
  # 6 barge-in
  pg.evaluate('say("khoan đã cho chị hỏi cái này",false)'); pg.wait_for_timeout(150)
  res['6 khách chen lời → dừng']= st()=='standby' and pg.evaluate('__expertDebug.F.playOpen')==False
  pg.wait_for_timeout(1500); res['không tự nói tiếp sau khi bị ngắt']= st()=='standby' and pg.evaluate('__ws.length')==2
  # 7 stop button
  pg.evaluate("document.getElementById('askRow').hidden=false"); pg.fill('#typed','Vốn bao nhiêu thì phòng hộ được'); pg.click('#invite'); pg.wait_for_timeout(250); pg.click('#stop'); pg.wait_for_timeout(600)
  res['7 nút Dừng AI']= st()=='standby'
  # double invite
  n=pg.evaluate('__fetches'); pg.evaluate("document.getElementById('askRow').hidden=false"); pg.fill('#typed','Hỏi thử'); pg.evaluate("document.getElementById('invite').click();document.getElementById('invite').click();"); pg.wait_for_timeout(2600)
  res['bấm Mời 2 lần chỉ 1 lượt']= pg.evaluate('__fetches')==n+1 and st()=='standby'
  # 14/15 network drop
  pg.evaluate('__dropNext=true'); pg.evaluate("document.getElementById('askRow').hidden=false"); pg.fill('#typed','Câu hỏi khi mất mạng'); pg.click('#invite'); pg.wait_for_timeout(500)
  s1=st(); w=pg.evaluate('__ws.length'); pg.wait_for_timeout(2000)
  res['14/15 mất mạng: dừng, không tự phát lại']= s1=='standby' and pg.evaluate('__ws.length')==w and 'Mất kết nối' in pg.inner_text('#status')
  # table
  pg.evaluate('say("TradePro ơi cho anh chị xem bảng tính hai mươi lượng vàng giảm mười triệu phòng hộ một nửa")'); pg.wait_for_timeout(2300)
  tbl=pg.inner_text('#calcTable'); res['bảng tính hiện đúng số']= pg.is_visible('#calc') and '−200 triệu' in tbl and '100 triệu' in tbl and '−100 triệu' in tbl
  pg.wait_for_timeout(2500); pg.screenshot(path='/tmp/desktop-table.png',full_page=True)
  # manual mode
  pg.uncheck('#voiceMode'); n=pg.evaluate('__fetches'); pg.evaluate('say("TradePro ơi giải thích giúp anh")'); pg.wait_for_timeout(2300)
  res['tắt gọi bằng giọng → chỉ nút Mời']= pg.evaluate('__fetches')==n
  # 17 end
  pg.click('#end'); pg.wait_for_timeout(300)
  res['17 kết thúc giải phóng mic']= st()=='idle' and pg.evaluate('__sr.aborted') and pg.evaluate("__expertDebug.F.invite()")==0
  res['không lỗi JS']= not errs
  m=b.new_page(viewport={'width':390,'height':844},device_scale_factor=2); m.add_init_script(MOCK)
  m.goto('http://127.0.0.1:8765/goi-chuyen-gia.html'); m.click('#start'); m.check('#consentCheck'); m.click('#consentYes'); m.wait_for_timeout(200)
  m.screenshot(path='/tmp/mobile.png',full_page=True)
  sw=m.evaluate('document.documentElement.scrollWidth'); res['20 điện thoại không tràn ngang']= sw<=390
  b.close()
for k,v in res.items(): print('✓' if v else '✗',k)
print(errs)

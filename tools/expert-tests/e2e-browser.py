# Kiểm thử trình duyệt thật cho cuộc gọi 03 (gọi video), AI giả lập. Chạy: python3 tools/expert-tests/e2e-browser.py
import http.server, threading, functools, os
from playwright.sync_api import sync_playwright
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','thu-vien-tai-lieu-github')
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),functools.partial(Q,directory=ROOT))
threading.Thread(target=srv.serve_forever,daemon=True).start()
MOCK=r"""
window.__fetches=0; window.__ws=[]; window.__mic=0;
const of=window.fetch; window.fetch=async(u,o)=>{ if(String(u).includes('live-token')){window.__fetches++; window.__lastMode=JSON.parse(o.body).mode; return new Response(JSON.stringify({token:'t',model:'m',ws:'wss://fake',voice:'Charon',prompt:'p',tools:[{functionDeclarations:[]}],realtimeInputConfig:{automaticActivityDetection:{silenceDurationMs:600}}}),{status:200});} return of(u,o);};
class FakeWS{constructor(u){this.sent=[];this.readyState=1;window.__ws.push(this);setTimeout(()=>this.onopen&&this.onopen(),10);}
 send(d){const m=JSON.parse(d); if(m.realtimeInput&&m.realtimeInput.audio){window.__mic++;return;} this.sent.push(m); if(m.setup){this.setup=m.setup; setTimeout(()=>this.onmessage&&this.onmessage({data:JSON.stringify({setupComplete:{}})}),20);} }
 close(){this.closed=true;}}
window.WebSocket=FakeWS;
"""
res={}
with sync_playwright() as p:
  b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
  c=b.new_page(viewport={'width':1366,'height':768}); c.add_init_script(MOCK); err=[]; c.on('pageerror',lambda e:err.append(str(e)))
  c.goto('http://127.0.0.1:8765/goi-chuyen-gia.html'); c.screenshot(path='/tmp/v-idle.png')
  c.wait_for_timeout(600)
  res['Màn chờ: chỉ 1 nút gọi, video đứng chờ đang chạy']= c.is_visible('#start') and not c.is_visible('.bar') and not c.evaluate("document.getElementById('idle').paused")
  res['Mở trang là kết nối sẵn AI nhưng KHÔNG mở mic, không gửi âm thanh']= c.evaluate('__ws.length')==1 and c.evaluate('__mic')==0 and c.evaluate('__expertDebug.state')=='idle'
  c.click('#start'); c.wait_for_timeout(700)
  st=lambda: c.evaluate('__expertDebug.state')
  res['Bấm gọi dùng luôn phiên đã kết nối sẵn (không chờ kết nối lại)']= c.evaluate('__ws.length')==1 and st()=='listening'
  c.wait_for_timeout(800)
  res['1 bấm là vào gọi, đang nghe']= st()=='listening' and c.evaluate('__lastMode')=='expert-live'
  res['setup có nghe lời nói, công cụ, cấu hình trả lời nhanh']= c.evaluate("!!__ws[0].setup.inputAudioTranscription && !!__ws[0].setup.tools && !!__ws[0].setup.realtimeInputConfig")
  res['Mic bật → âm thanh gửi lên AI']= c.evaluate('__mic')>3
  srv=lambda o: c.evaluate("m=>__ws[__ws.length-1].onmessage({data:JSON.stringify(m)})", o)
  aud="AAAA"*3000
  srv({'serverContent':{'inputTranscription':{'text':'vàng giảm thì sao em'}}}); c.wait_for_timeout(50)
  res['Phụ đề hiện lời người hỏi']= 'vàng giảm' in c.inner_text('#cap')
  srv({'serverContent':{'outputTranscription':{'text':'Dạ, nếu vàng giảm '},'modelTurn':{'parts':[{'inlineData':{'mimeType':'audio/pcm;rate=24000','data':aud}}]}}}); c.wait_for_timeout(120)
  res['AI nói → video chạy + viền sáng']= st()=='speaking' and c.evaluate("!document.getElementById('vid').paused")
  c.screenshot(path='/tmp/v-speaking.png')
  srv({'serverContent':{'interrupted':True}}); c.wait_for_timeout(600)
  res['Nói chen → AI dừng ngay, về video đứng chờ (vẫn chuyển động)']= st()=='listening' and c.evaluate("document.getElementById('vid').paused && !document.getElementById('idle').paused && getComputedStyle(document.getElementById('vid')).opacity<0.5")
  c.click('#mic'); c.wait_for_timeout(50); n=c.evaluate('__mic'); c.wait_for_timeout(800)
  res['Tắt mic → ngừng gửi âm thanh, báo hết luồng, nút có gạch']= c.evaluate('__mic')==n and c.evaluate("__ws[__ws.length-1].sent.some(x=>x.realtimeInput&&x.realtimeInput.audioStreamEnd)") and c.get_attribute('#mic','data-off')=='true'
  c.screenshot(path='/tmp/v-micoff.png')
  c.click('#mic'); c.wait_for_timeout(600)
  res['Bật mic lại → gửi tiếp']= c.evaluate('__mic')>n and c.get_attribute('#mic','data-off')=='false'
  srv({'toolCall':{'functionCalls':[{'id':'9','name':'tinh_phong_ho','args':{'loai':'tuyen_tinh','khoi_luong':20,'gia_hien_tai':150e6,'gia_tuong_lai':140e6,'ty_le_phong_ho':0.5,'hang_hoa':'vàng','don_vi':'lượng'}}]}}); c.wait_for_timeout(100)
  tr=c.evaluate("JSON.stringify(__ws[__ws.length-1].sent.filter(x=>x.toolResponse))"); tbl=c.inner_text('#calcTable')
  res['Bảng tính hiện đúng số (−200tr, +100tr, −100tr)']= c.is_visible('#calc') and '-100000000' in tr and '−200 triệu' in tbl and '−100 triệu' in tbl
  c.screenshot(path='/tmp/v-table.png')
  srv({'serverContent':{'outputTranscription':{'text':'abc '},'modelTurn':{'parts':[{'inlineData':{'mimeType':'audio/pcm;rate=24000','data':aud}}]}}}); c.wait_for_timeout(60)
  c.click('#stop'); c.wait_for_timeout(60)
  srv({'serverContent':{'modelTurn':{'parts':[{'inlineData':{'mimeType':'audio/pcm;rate=24000','data':aud}}]}}}); c.wait_for_timeout(60)
  res['Nút Dừng AI: bỏ phần còn lại của câu']= st()=='listening'
  srv({'serverContent':{'turnComplete':True}})
  k=c.evaluate('__ws.length'); srv({'goAway':{'timeLeft':'10s'}}); c.wait_for_timeout(500)
  nxt=c.evaluate("JSON.stringify(__ws[__ws.length-1].sent)")
  res['Hết phiên → tự nối, chỉ gửi ngữ cảnh, không phát lại']= c.evaluate('__ws.length')==k+1 and 'Ngữ cảnh trước đó' in nxt and '"turnComplete":false' in nxt and st()=='listening'
  c.evaluate("__ws[__ws.length-1].onclose()"); c.wait_for_timeout(1800)
  res['Rớt mạng → tự nối lại']= c.evaluate('__ws.length')==k+2 and st()=='listening'
  c.click('#end'); c.wait_for_timeout(300)
  res['Kết thúc → tắt mic, đóng kết nối, về màn chờ']= st()=='idle' and c.evaluate('__expertDebug.L')==None and c.is_visible('#start')
  c.wait_for_timeout(1800); n2=c.evaluate('__mic'); c.wait_for_timeout(600)
  res['Sau khi kết thúc: kết nối sẵn cho lần gọi sau, mic vẫn tắt']= c.evaluate('__expertDebug.L')!=None and c.evaluate('__mic')==n2
  res['Không lỗi JS']= not err
  m=b.new_page(viewport={'width':390,'height':844},device_scale_factor=2); m.add_init_script(MOCK)
  m.goto('http://127.0.0.1:8765/goi-chuyen-gia.html'); m.click('#start'); m.wait_for_timeout(900)
  m.evaluate("m=>__ws[0].onmessage({data:JSON.stringify(m)})",{'serverContent':{'outputTranscription':{'text':'Dạ, nếu chị có hai mươi lượng vàng mà giá giảm mười triệu mỗi lượng thì tài sản giảm hai trăm triệu.'}}})
  m.screenshot(path='/tmp/v-mobile.png')
  res['Điện thoại: không tràn, nút nằm trong màn hình']= m.evaluate('document.documentElement.scrollWidth')<=390 and m.evaluate("document.getElementById('end').getBoundingClientRect().bottom")<=844
  b.close()
for k2,v in res.items(): print('✓' if v else '✗',k2)

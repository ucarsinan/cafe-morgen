"""Lokale Demo starten mit python3 cafe.py --open. Nur auf diesem Rechner erreichbar."""
import datetime as dt, json, os, secrets, sqlite3, sys, time, webbrowser
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs
from zoneinfo import ZoneInfo
from contextlib import closing

HERE = Path(__file__).resolve().parent
PORT = int(os.environ.get("CAFE_TEST_PORT","48363"))
URL = "http://127.0.0.1:"+str(PORT)
DB = HERE / ("test.sqlite" if "CAFE_TEST_PORT" in os.environ else "cafe.sqlite")
ASSETS = HERE
FILES = {"/": (HERE/"index.html","text/html; charset=utf-8"), "/cafe.css": (HERE/"cafe.css","text/css"), "/cafe.js": (HERE/"cafe.js","text/javascript")}
for file in ("raum.png","mohn.jpg","archivo.woff2","fraunces.woff2"):
    FILES["/"+file]=(ASSETS/file,{"png":"image/png","jpg":"image/jpeg","woff2":"font/woff2"}[file.split(".")[-1]])
# Only the indoor, reservable tables. Walk-in places are counted separately.
TABLES = [2,2,4,4,6]
ITEMS = ["espresso","cappuccino","filter","tea","egg","bircher","mohn","orange"]
def now():
    return dt.datetime.now(ZoneInfo("Europe/Berlin"))
def setup():
    with closing(sqlite3.connect(DB)) as c, c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS bookings(token TEXT PRIMARY KEY,day TEXT,tbl INT,start INT,finish INT,party INT);
        CREATE TABLE IF NOT EXISTS sold(day TEXT, product TEXT,PRIMARY KEY(day,product));
        CREATE TABLE IF NOT EXISTS walkin(id INTEGER PRIMARY KEY, stamp REAL, counts TEXT);
        """)
        today=now().date().isoformat()
        c.execute('DELETE FROM bookings WHERE day<?',(today,))
        c.execute('DELETE FROM sold WHERE day<?',(today,))

def slots(c,q):
    stamp=now()
    day=dt.date.fromisoformat(q['day'])
    n,duration=int(q['party']),int(q['duration'])
    if not (0 <= (day-stamp.date()).days <= 28 and 1<=n<=6 and duration in [30,60,90,120]):
        raise ValueError
    start,end=(540,1020) if day.weekday()>4 else (480,1080)
    taken=c.execute("SELECT tbl,start,finish FROM bookings WHERE day=?",(day.isoformat(),)).fetchall()
    result={}
    for t in range(start,end-duration+1,30):
        if day==stamp.date() and t<=stamp.hour*60+stamp.minute: continue
        for i,size in enumerate(TABLES):
            if n<=size and not any(k==i and t<b and t+duration>a for k,a,b in taken):
                result[t]=i
                break
    return result

def state(c):
    stamp=now()
    today=stamp.date()
    minutes=stamp.hour*60+stamp.minute
    inside=(540<=minutes<1020) if today.weekday()>4 else (480<=minutes<1080)
    row=c.execute("SELECT stamp,counts FROM walkin WHERE id=1").fetchone()
    info=None
    if inside and row and 0<=time.time()-row[0]<600:
        info=dict(counts=json.loads(row[1]),stamp=round(row[0]*1000),ttl=max(0,int(1000*(row[0]+600-time.time()))))
    return dict(today=today.isoformat(),last=(today+dt.timedelta(days=28)).isoformat(),isOpen=inside,version=round(row[0]*1000) if row else 0,
                sold=[x[0] for x in c.execute("SELECT product FROM sold WHERE day=?",(today.isoformat(),))],walk=info)

def change(c,path,p):
    c.execute("BEGIN IMMEDIATE")
    if path=="/stock":
        if p['id'] not in ITEMS or type(p['sold'])!=bool: raise ValueError
        c.execute('INSERT OR IGNORE INTO sold VALUES(?,?)' if p['sold'] else 'DELETE FROM sold WHERE day=? AND product=?',(now().date().isoformat(),p['id']))
    elif path=="/walk":
        current=state(c)
        if not current['isOpen']: return dict(error='Das Café ist gerade geschlossen.')
        if p['version']!=current['version']: return dict(error='Stand hat sich geändert. Bitte nochmals prüfen.')
        counts=p['counts']
        if not isinstance(counts,list) or len(counts)!=4 or not all(type(n)==int and 0<=n<=20 for n in counts): raise ValueError
        c.execute("INSERT OR REPLACE INTO walkin VALUES(1,?,?)",(time.time(),json.dumps(counts)))
    elif path=="/reserve":
        table=slots(c,p).get(int(p['start']))
        if table is None: return dict(error="Dieser Termin ist gerade weggefallen. Bitte wähle eine andere Uhrzeit.")
        token=secrets.token_urlsafe(16)
        c.execute("INSERT INTO bookings VALUES(?,?,?,?,?,?)",(token,dt.date.fromisoformat(p["day"]).isoformat(),table,int(p["start"]),int(p["start"])+int(p["duration"]),int(p["party"])))
        return dict(token=token)
    elif path=="/cancel":
        c.execute("DELETE FROM bookings WHERE token=?",(p["token"],))
        return dict(ok=True)
    else: raise ValueError
    return state(c)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def reply(self,data,status=200,mime="application/json"):
        if not isinstance(data,bytes): data=json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store" if "json" in mime else "no-cache")
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.headers.get("Host")!=URL[7:]:return self.send_error(403)
        u=urlsplit(self.path)
        if u.path in FILES:
            file,mime=FILES[u.path]
            content=file.read_bytes()
            if u.path=="/":
                content=content.replace(b'data-mode="preview"',b'data-mode="shared"').replace(b'Nur in diesem Browserprofil',b'Gemeinsame lokale Probe')
            return self.reply(content,mime=mime)
        if u.path=="/favicon.ico": return self.reply(b"",204)
        try:
            with closing(sqlite3.connect(DB)) as c:
                if u.path=="/state":return self.reply(state(c))
                if u.path=="/slots":return self.reply(list(slots(c,{k:v[0] for k,v in parse_qs(u.query).items()})))
        except (ValueError,TypeError,KeyError):return self.reply(dict(error="Bitte prüfe deine Auswahl."),400)
        self.send_error(404)
    def do_POST(self):
        if self.headers.get("Host")!=URL[7:] or self.headers.get("Origin")!=URL or self.headers.get_content_type()!="application/json": return self.send_error(403)
        try:
            n=int(self.headers.get("Content-Length",0))
            if not 0<n<2048: raise ValueError
            p=json.loads(self.rfile.read(n))
            with closing(sqlite3.connect(DB)) as c,c:
                data=change(c,self.path,p)
            self.reply(data,409 if "error" in data else 200)
        except (ValueError,TypeError,KeyError,OverflowError,sqlite3.ProgrammingError):
            self.reply(dict(error="Bitte prüfe deine Eingaben."),400)
if __name__=="__main__":
    setup()
    httpd=ThreadingHTTPServer(("127.0.0.1",PORT),Handler)
    print("Café Morgen · Lokale Probe",URL,flush=True)
    if "--open" in sys.argv:webbrowser.open(URL)
    try:httpd.serve_forever()
    except KeyboardInterrupt:pass

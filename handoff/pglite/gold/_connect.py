import subprocess, json, re, datetime, decimal
class Cur:
    def __init__(s,p): s.p=p; s.rows=[]
    def execute(s,q,a=None):
        if a is not None:
            n=[0]
            def f(m):
                if m.group(0)=='%%': return '%'
                n[0]+=1; return '$%d'%n[0]
            q=re.sub(r'%%|%s',f,q)
        def enc(v): return v.isoformat() if isinstance(v,(datetime.date,datetime.datetime)) else (str(v) if isinstance(v,decimal.Decimal) else v)
        s.p.stdin.write(json.dumps({'q':q,'a':[enc(v) for v in (a or [])]})+'\n'); s.p.stdin.flush()
        r=json.loads(s.p.stdout.readline())
        if 'err' in r: raise Exception(r['err'])
        def dec(v,o):
            if v is None: return v
            if o==1700: return decimal.Decimal(str(v))
            if o==1082: return datetime.date.fromisoformat(v)
            return v
        s.description=[(c,) for c,_ in r['f']]; s.rows=[tuple(dec(v,o) for v,(c,o) in zip(row,r['f'])) for row in r['rows']]
    def fetchone(s): return s.rows.pop(0) if s.rows else None
    def fetchall(s): x=s.rows; s.rows=[]; return x
class Conn:
    def __init__(s,m):
        s.p=subprocess.Popen(['node',__file__.replace('_connect.py','bridge.mjs'),m],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        assert s.p.stdout.readline().strip()=='ready'
    def cursor(s): return Cur(s.p)
    def close(s): s.p.stdin.close()
def connect(m): return Conn(m)

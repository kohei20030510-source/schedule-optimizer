"""Small tutoring schedule optimizer using binary mixed-integer programming."""
from collections import defaultdict
from dataclasses import dataclass
from math import isfinite
import csv
import json
from pathlib import Path

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix


@dataclass
class Result:
    lessons: list
    unassigned: list
    requested: int
    status: str


def load(path):
    with open(path, encoding='utf-8-sig') as f:
        return json.load(f)


def validate(d):
    """Reject malformed or ambiguous input before constructing the model."""
    if not isinstance(d, dict):
        raise ValueError('入力はJSONオブジェクトにしてください。')
    def ids(rows, label):
        if not isinstance(rows, list) or not rows:
            raise ValueError(f'{label}は1件以上必要です。')
        out = []
        for r in rows:
            if not isinstance(r, dict) or not isinstance(r.get('id'), str) or not r['id'].strip():
                raise ValueError(f'{label}に有効なidが必要です。')
            out.append(r['id'])
        if len(set(out)) != len(out):
            raise ValueError(f'{label}のidが重複しています。')
        return set(out)
    def positive(x, label):
        if type(x) is not int or x < 1:
            raise ValueError(f'{label}は正の整数にしてください。')
    def slot_list(xs, label):
        if not isinstance(xs, list) or any(not isinstance(x, str) or x not in slots for x in xs) or len(set(xs)) != len(xs):
            raise ValueError(f'{label}の時間枠が不正または重複しています。')
    slots = ids(d.get('slots'), '時間枠')
    teachers = ids(d.get('teachers'), '講師')
    ids(d.get('students'), '生徒')
    seen = set()
    for s in d['slots']:
        if not isinstance(s.get('day'), str) or not isinstance(s.get('time'), str):
            raise ValueError('時間枠にdayとtimeが必要です。')
        try:
            h,m = map(int, s['time'].split(':'))
            if not (0 <= h < 24 and 0 <= m < 60): raise ValueError()
        except (ValueError, TypeError):
            raise ValueError('timeはHH:MM形式で指定してください。') from None
        k=(s['day'],h,m)
        if k in seen: raise ValueError('同一日時の時間枠が重複しています。')
        seen.add(k)
    positive(d.get('max_booths', 4), '同時使用ブース数')
    for t in d['teachers']:
        slot_list(t.get('available'), f"講師 {t['id']}")
        if not isinstance(t.get('subjects'), list) or not t['subjects'] or any(not isinstance(x,str) or not x.strip() for x in t['subjects']):
            raise ValueError('講師の担当科目が不正です。')
        positive(t.get('max_consecutive',2),'講師の連続上限')
        if t.get('capacity',2) not in (1,2): raise ValueError('講師の定員は1または2です。')
    for s in d['students']:
        slot_list(s.get('available'),f"生徒 {s['id']}")
        slot_list(s.get('preferred',[]),f"生徒 {s['id']}の希望")
        if not set(s.get('preferred',[])) <= set(s['available']): raise ValueError('希望時間は通塾可能時間に含めてください。')
        positive(s.get('max_consecutive',2),'生徒の連続上限')
        if not isinstance(s.get('requests'),list) or not s['requests']: raise ValueError('生徒の授業希望が必要です。')
        for r in s['requests']:
            if not isinstance(r,dict) or not isinstance(r.get('subject'),str) or not r['subject'].strip(): raise ValueError('希望科目が不正です。')
            positive(r.get('count'),'希望コマ数')
            if r.get('mode','pair') not in ('pair','solo'): raise ValueError('modeはpairまたはsoloです。')
            if r.get('teacher') is not None and r['teacher'] not in teachers: raise ValueError('固定講師が存在しません。')


def optimize(d, time_limit=15):
    """Lexicographic objective: maximize fulfilled lessons, then preferences,
    then minimize active teacher-days and active teaching slots (weighted).
    All capacity and availability rules are hard constraints.
    """
    validate(d)
    if not isfinite(time_limit) or time_limit <= 0: raise ValueError('制限時間は正の数にしてください。')
    slots={s['id']:s for s in d['slots']}; teachers={t['id']:t for t in d['teachers']}
    students={s['id']:s for s in d['students']}
    byday=defaultdict(list)
    for s in slots.values(): byday[s['day']].append(s['id'])
    for day in byday:
        byday[day].sort(key=lambda sid:tuple(map(int,slots[sid]['time'].split(':'))))
    requests={(s['id'],i):r for s in students.values() for i,r in enumerate(s['requests'])}
    total=sum(r['count'] for r in requests.values())
    names=[]; rows=[]; low=[]; high=[]
    def var(key):
        names.append(key); return len(names)-1
    def rule(terms, lb=-np.inf, ub=np.inf):
        rows.append(dict(terms)); low.append(lb); high.append(ub)
    a={}; req=defaultdict(list); st=defaultdict(list); ts=defaultdict(list)
    for (sid,i),r in requests.items():
        s=students[sid]
        for tid,t in teachers.items():
            if r['subject'] not in t['subjects'] or (r.get('teacher') and r['teacher']!=tid): continue
            for k in slots:
                if k not in s['available'] or k not in t['available']: continue
                j=var(('lesson',sid,i,tid,k)); a[j]=(sid,i,tid,k)
                req[sid,i].append(j); st[sid,k].append(j); ts[tid,k].append(j)
    if not a:
        return Result([], [dict(student=sid,subject=r['subject'],missing=r['count'],reason='対応可能な講師・時間枠なし') for (sid,i),r in requests.items()],total,'optimal')
    active={(tid,k):var(('active',tid,k)) for tid,k in ts}
    days={(tid,day):var(('day',tid,day)) for tid in teachers for day in byday if any((tid,k) in active for k in byday[day])}
    for key,r in requests.items(): rule({j:1 for j in req[key]},ub=r['count'])
    for js in st.values(): rule({j:1 for j in js},ub=1)
    for (tid,k),js in ts.items():
        cap=teachers[tid].get('capacity',2); y=active[tid,k]
        weights={j:cap if requests[a[j][:2]].get('mode','pair')=='solo' else 1 for j in js}
        rule({**weights,y:-cap},ub=0)
        rule({**{j:-1 for j in js},y:1},ub=0)
        z=days[tid,slots[k]['day']]; rule({y:1,z:-1},ub=0)
    for (tid,day),z in days.items():
        rule({**{active[tid,k]:-1 for k in byday[day] if (tid,k) in active},z:1},ub=0)
    for k in slots:
        rule({y:1 for (tid,s),y in active.items() if s==k},ub=d.get('max_booths',4))
    # Consecutive refers to adjacent configured slots within each day.
    for tid,t in teachers.items():
        m=t.get('max_consecutive',2)
        for ks in byday.values():
            for i in range(len(ks)-m):
                rule({active[tid,k]:1 for k in ks[i:i+m+1] if (tid,k) in active},ub=m)
    for sid,s in students.items():
        m=s.get('max_consecutive',2)
        for ks in byday.values():
            for i in range(len(ks)-m):
                rule({j:1 for k in ks[i:i+m+1] for j in st.get((sid,k),[])},ub=m)
    n=len(names)
    def solve(c):
        rr=[];cc=[];vv=[]
        for i,row in enumerate(rows):
            for j,v in row.items(): rr.append(i);cc.append(j);vv.append(v)
        matrix=coo_matrix((vv,(rr,cc)),shape=(len(rows),n)).tocsc()
        return milp(c,integrality=np.ones(n),bounds=Bounds(np.zeros(n),np.ones(n)),constraints=LinearConstraint(matrix,low,high),options={'time_limit':time_limit,'mip_rel_gap':0.0})
    primary=np.zeros(n); primary[list(a)]=-1
    res=solve(primary)
    if res.x is None: raise RuntimeError('解を取得できませんでした。条件または制限時間を確認してください。')
    def count(x): return sum(x[j]>.5 for j in a)
    best=count(res.x); status='optimal' if res.status==0 else 'feasible'
    rule({j:1 for j in a},lb=best,ub=best)
    # One extra preferred lesson outweighs all possible activation costs.
    c=np.zeros(n); weight=2*len(days)+len(active)+1
    for j,(sid,i,tid,k) in a.items():
        c[j]=-weight if k in students[sid].get('preferred',[]) else 0
    for j in active.values(): c[j]=1
    for j in days.values(): c[j]=2
    second=solve(c)
    if second.x is not None and count(second.x)==best:
        res=second
        if second.status!=0: status='feasible'
    else: status='feasible'
    output=[]; counts=defaultdict(int)
    for j,(sid,i,tid,k) in a.items():
        if res.x[j]>.5:
            r=requests[sid,i]; counts[sid,i]+=1
            output.append(dict(day=slots[k]['day'],time=slots[k]['time'],slot=k,teacher=tid,student=sid,subject=r['subject'],mode=r.get('mode','pair'),preferred=k in students[sid].get('preferred',[])))
    order={k:i for i,k in enumerate(slots)}
    output.sort(key=lambda r:(order[r['slot']],r['teacher'],r['student']))
    missing=[dict(student=sid,subject=r['subject'],missing=r['count']-counts[sid,i],reason='対応可能な講師・時間枠なし' if not req[sid,i] else '他の制約との競合・割当不足') for (sid,i),r in requests.items() if counts[sid,i]<r['count']]
    return Result(output,missing,total,status)


def export_csv(result,path):
    fields=['day','time','slot','teacher','student','subject','mode','preferred']
    with open(path,'w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields); w.writeheader(); w.writerows(result.lessons)
    p=Path(path); missing=p.with_name(p.stem+'_unassigned.csv')
    with missing.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=['student','subject','missing','reason']); w.writeheader();w.writerows(result.unassigned)
    return missing

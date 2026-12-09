import copy
import unittest
from pathlib import Path
from collections import Counter
from optimizer import optimize, load, export_csv
import tempfile

ROOT=Path(__file__).resolve().parents[1]
def fixture():
    return {'max_booths':1,'slots':[{'id':f's{i}','day':'月','time':f'{15+i}:00'} for i in range(1,4)],'teachers':[{'id':'t','subjects':['数学'],'available':['s1','s2','s3'],'max_consecutive':2}], 'students':[{'id':f'u{i}','available':['s1','s2','s3'],'preferred':['s1'],'requests':[{'subject':'数学','count':1}]} for i in range(3)]}
class Tests(unittest.TestCase):
    def test_demo(self):
        r=optimize(load(ROOT/'sample/demo.json')); self.assertEqual(len(r.lessons),16); self.assertEqual(r.status,'optimal'); self.assertFalse(r.unassigned)
    def test_pair(self):
        r=optimize(fixture());self.assertEqual(len(r.lessons),3);self.assertEqual(max(Counter(x['slot'] for x in r.lessons).values()),2)
    def test_solo(self):
        d=fixture();d['students'][0]['requests'][0]['mode']='solo';r=optimize(d)
        x=next(x for x in r.lessons if x['student']=='u0');self.assertEqual(sum(y['slot']==x['slot'] for y in r.lessons),1)
    def test_subject(self):
        d=fixture();d['students'][0]['requests'][0]['subject']='英語';r=optimize(d);self.assertEqual(len(r.lessons),2);self.assertIn('なし',r.unassigned[0]['reason'])
    def test_student_collision(self):
        d=fixture();d['students']=d['students'][:1];d['students'][0]['requests']=[{'subject':'数学','count':1},{'subject':'数学','count':1}];r=optimize(d);self.assertEqual(len(set(x['slot'] for x in r.lessons)),2)
    def test_consecutive(self):
        d=fixture();d['students']=d['students'][:1];d['students'][0]['requests'][0]['count']=3;r=optimize(d);self.assertEqual(len(r.lessons),2)
    def test_preference(self):
        d=fixture();d['students']=d['students'][:1];r=optimize(d);self.assertEqual(r.lessons[0]['slot'],'s1')
    def test_fixed_teacher(self):
        d=fixture();t=copy.deepcopy(d['teachers'][0]);t['id']='t2';d['teachers'].append(t);d['students'][0]['requests'][0]['teacher']='t2';r=optimize(d);self.assertEqual(next(x for x in r.lessons if x['student']=='u0')['teacher'],'t2')
    def test_invalid(self):
        d=fixture();d['students'][0]['available']=['bad'];self.assertRaises(ValueError,optimize,d)
    def test_booths(self):
        d=fixture();t=copy.deepcopy(d['teachers'][0]);t['id']='t2';d['teachers'].append(t);d['students'][0]['requests'][0].update(teacher='t',mode='solo');d['students'][1]['requests'][0].update(teacher='t2',mode='solo');r=optimize(d);self.assertNotEqual(next(x for x in r.lessons if x['student']=='u0')['slot'],next(x for x in r.lessons if x['student']=='u1')['slot'])
    def test_availability(self):
        d=fixture();d['students'][0]['available']=['s3'];d['students'][0]['preferred']=[];r=optimize(d);self.assertEqual(next(x for x in r.lessons if x['student']=='u0')['slot'],'s3')
    def test_csv(self):
        r=optimize(fixture());
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'test.csv';m=export_csv(r,p);self.assertTrue(p.exists() and m.exists());self.assertIn('student',p.read_text(encoding='utf-8-sig'))
if __name__=='__main__':unittest.main()

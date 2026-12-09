"""Desktop UI for editing sample conditions, optimizing and exporting schedules."""
import json
from pathlib import Path
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
from optimizer import load, optimize, export_csv

ROOT=Path(__file__).resolve().parent

class App(tk.Tk):
    def __init__(self):
        super().__init__(); self.title('授業スケジュール自動作成'); self.geometry('1060x720'); self.minsize(800,550)
        self.result=None
        style=ttk.Style(self); style.configure('Treeview',rowheight=27)
        top=ttk.Frame(self,padding=16); top.pack(fill='x')
        ttk.Label(top,text='授業スケジュール自動作成',font=('Yu Gothic UI',17)).pack(anchor='w')
        ttk.Label(top,text='講師・生徒の条件から授業を割り当てる数理最適化デモ').pack(anchor='w',pady=(3,12))
        bar=ttk.Frame(top); bar.pack(fill='x')
        for label,cmd in [('サンプル読込',self.sample),('条件ファイルを開く',self.open_file),('条件を保存',self.save),('時間割を作成',self.run),('CSV出力',self.export)]:
            ttk.Button(bar,text=label,command=cmd).pack(side='left',padx=(0,8))
        self.status=tk.StringVar(value='サンプル読込後、時間割を作成してください。')
        ttk.Label(top,textvariable=self.status,wraplength=1000).pack(anchor='w',pady=(12,0))
        self.tabs=ttk.Notebook(self); self.tabs.pack(fill='both',expand=True,padx=16,pady=(0,16))
        self.input=ttk.Frame(self.tabs); self.grid_page=ttk.Frame(self.tabs); self.list_page=ttk.Frame(self.tabs); self.missing_page=ttk.Frame(self.tabs)
        for f,t in [(self.input,'入力条件（JSON）'),(self.grid_page,'時間割'),(self.list_page,'割当一覧'),(self.missing_page,'未割当')]: self.tabs.add(f,text=t)
        ttk.Label(self.input,text='JSONの講師・生徒・時間枠を編集できます。詳しくはREADMEを参照してください。',padding=10).pack(anchor='w')
        f=ttk.Frame(self.input); f.pack(fill='both',expand=True,padx=10,pady=(0,10)); self.editor=tk.Text(f,undo=True,font=('Consolas',11),wrap='none'); self.editor.pack(side='left',fill='both',expand=True)
        sc=ttk.Scrollbar(f,orient='vertical',command=self.editor.yview); sc.pack(side='right',fill='y'); self.editor.configure(yscrollcommand=sc.set)
        self.grid_text=tk.Text(self.grid_page,wrap='none',font=('Consolas',11),padx=12,pady=12,state='disabled'); self.grid_text.pack(fill='both',expand=True)
        self.tree=self.table(self.list_page,['曜日','時刻','講師','生徒','科目','指導区分','希望枠'],[65,80,110,110,110,100,90])
        self.missing=self.table(self.missing_page,['生徒','科目','不足コマ','理由'],[120,100,100,350]); self.sample()
    def table(self,parent,columns,widths):
        tree=ttk.Treeview(parent,columns=columns,show='headings'); tree.pack(side='left',fill='both',expand=True)
        for c,w in zip(columns,widths): tree.heading(c,text=c); tree.column(c,width=w,anchor='w')
        sc=ttk.Scrollbar(parent,orient='vertical',command=tree.yview);sc.pack(side='right',fill='y');tree.configure(yscrollcommand=sc.set);return tree
    def set_input(self,d):
        self.editor.delete('1.0','end'); self.editor.insert('1.0',json.dumps(d,ensure_ascii=False,indent=2)); self.result=None;self.clear_output();self.tabs.select(self.input); self.status.set('入力条件を読み込みました。時間割を作成してください。')
    def sample(self): self.set_input(load(ROOT/'sample/demo.json'))
    def open_file(self):
        path=filedialog.askopenfilename(filetypes=[('JSON','*.json'),('All','*.*')]);
        if path:
            try: self.set_input(load(path))
            except Exception as e: messagebox.showerror('読込エラー',str(e))
    def data(self): return json.loads(self.editor.get('1.0','end'))
    def save(self):
        try: d=self.data()
        except Exception as e: messagebox.showerror('入力エラー',str(e));return
        path=filedialog.asksaveasfilename(defaultextension='.json',filetypes=[('JSON','*.json')]);
        if path: Path(path).write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding='utf-8')
    def clear_output(self):
        for tree in [self.tree,self.missing]: tree.delete(*tree.get_children())
        self.grid_text.configure(state='normal');self.grid_text.delete('1.0','end');self.grid_text.configure(state='disabled')
    def run(self):
        self.result=None; self.clear_output(); self.status.set('計算中…'); self.update_idletasks()
        try: d=self.data(); self.result=optimize(d)
        except Exception as e: self.status.set('入力または計算エラー'); messagebox.showerror('エラー',str(e));return
        r=self.result
        for x in r.lessons: self.tree.insert('','end',values=(x['day'],x['time'],x['teacher'],x['student'],x['subject'],'1対1専用' if x['mode']=='solo' else '1対2可','○' if x['preferred'] else ''))
        for x in r.unassigned: self.missing.insert('','end',values=(x['student'],x['subject'],x['missing'],x['reason']))
        self.grid_text.configure(state='normal')
        for slot in d['slots']:
            xs=[x for x in r.lessons if x['slot']==slot['id']]
            self.grid_text.insert('end',f"{slot['day']}曜 {slot['time']}\n")
            if not xs: self.grid_text.insert('end','    授業なし\n')
            else:
                for tid in dict.fromkeys(x['teacher'] for x in xs):
                    lessons=[x for x in xs if x['teacher']==tid]
                    s=' / '.join(f"{x['student']}（{x['subject']}）" for x in lessons)
                    self.grid_text.insert('end',f'    {tid}: {s}\n')
        self.grid_text.configure(state='disabled');self.tabs.select(self.list_page)
        self.status.set(f'割当 {len(r.lessons)}/{r.requested} コマ | 未割当 {r.requested-len(r.lessons)} | 希望時間 {sum(x["preferred"] for x in r.lessons)} コマ | '+('最適解' if r.status=='optimal' else '実行可能解（最適性未確認）'))
    def export(self):
        if self.result is None: messagebox.showinfo('CSV出力','先に時間割を作成してください。');return
        path=filedialog.asksaveasfilename(defaultextension='.csv',filetypes=[('CSV','*.csv')],initialfile='schedule.csv')
        if path:
            try: p=export_csv(self.result,path);messagebox.showinfo('保存完了',f'時間割と未割当一覧を保存しました。\n{p.name}')
            except OSError as e: messagebox.showerror('出力エラー',str(e))

if __name__=='__main__': App().mainloop()

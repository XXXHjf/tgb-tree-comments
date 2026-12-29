# 离线引用匹配

运行单元测试只需 Python 3。在仓库根目录执行以下命令，测试会在内存中构造虚构评论。

~~~sh
python -B -m unittest discover -s experiments -p "test_*.py" -v
~~~

要试用匹配算法，可在 experiments 目录运行以下示例。两条评论使用同一段文字，第二条的引用提供了第一条的作者编号和时间。

~~~python
from match_quotes import analyze

first = dict(id="a", floor=1, userId="demo1", time="10:00", text="周末去公园", images=[])
second = dict(id="b", floor=2, userId="demo2", time="10:01", text="周末去公园", images=[],
              quote=dict(userId="demo1", time="10:00", text="周末去公园", images=[]))
data = {"samples": [{"url": "https://example.invalid/demo", "rows": [first, second]}]}
print(analyze(data)["relations"]["b"])
~~~

输出的父评论为 a，状态为 unique_in_sample。它表示样本中只有一个候选，缺少明确的引用编号时仍需复核。

两个脚本的命令行入口供自备数据离线分析。match_quotes.py 从同目录的 sample-pages-41-50.json 读取上述结构并写出 matching-results.json。audit_unmatched.py 再读取这两个文件，生成 unmatched-audit.json。公开仓库不附带采集数据，输入与输出均已忽略。运行命令行入口会覆盖同名输出。

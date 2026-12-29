/** A starter deck, so the module can be tried before importing one's own cards. */
export const SAMPLE_DECK = {
  name: '科技常识（示例）',
  description: '计算机与航天的基础知识，可以编辑或删除',
  topic: 'TECH',
}

export const SAMPLE_CARDS = [
  { question: '万维网（WWW）是谁发明的？', answer: '蒂姆·伯纳斯-李', note: '1989 年在欧洲核子研究中心（CERN）提出' },
  { question: '晶体管在哪一年、由哪里发明？', answer: '1947 年，贝尔实验室', note: '肖克利、巴丁、布拉顿，1956 年获诺贝尔物理学奖' },
  { question: '摩尔定律的内容是什么？', answer: '集成电路上可容纳的晶体管数量大约每两年翻一番', note: '戈登·摩尔 1965 年提出，1975 年修正为两年' },
  { question: 'HTTP 和 HTTPS 的默认端口分别是多少？', answer: 'HTTP 80，HTTPS 443' },
  { question: 'TCP 建立连接需要几次握手？', answer: '三次', note: 'SYN → SYN-ACK → ACK' },
  { question: 'Linux 内核由谁编写、哪一年首次发布？', answer: '林纳斯·托瓦兹，1991 年' },
  { question: 'Git 由谁编写、哪一年发布？', answer: '林纳斯·托瓦兹，2005 年', note: '为管理 Linux 内核源码而写' },
  { question: 'Python 语言的作者是谁？', answer: '吉多·范罗苏姆', note: '1991 年首次发布' },
  { question: 'Java 语言由哪家公司推出、哪一年发布？', answer: 'Sun Microsystems，1995 年', note: '主要设计者詹姆斯·高斯林' },
  { question: 'C 语言的设计者是谁？', answer: '丹尼斯·里奇', note: '20 世纪 70 年代初，贝尔实验室，用于重写 Unix' },
  { question: '图灵测试是谁在哪一年提出的？', answer: '艾伦·图灵，1950 年', note: '论文《计算机器与智能》' },
  { question: '冯·诺依曼结构的核心思想是什么？', answer: '存储程序：程序和数据存放在同一存储器中，由处理器依次取出指令执行' },
  { question: 'IPv4 和 IPv6 地址各是多少位？', answer: 'IPv4 32 位，IPv6 128 位' },
  { question: '1 字节等于多少比特？', answer: '8 比特' },
  { question: 'DNS 的作用是什么？', answer: '把域名解析成 IP 地址' },
  { question: 'CPU 和 GPU 的英文全称？', answer: 'Central Processing Unit（中央处理器），Graphics Processing Unit（图形处理器）' },
  { question: '第一颗人造地球卫星是哪颗、哪一年发射？', answer: '苏联斯普特尼克 1 号，1957 年' },
  { question: '中国第一颗人造地球卫星是哪颗、哪一年发射？', answer: '东方红一号，1970 年' },
  { question: '人类首次登月是哪次任务、哪一年？', answer: '阿波罗 11 号，1969 年 7 月', note: '阿姆斯特朗、奥尔德林登月' },
  { question: 'Transformer 架构出自哪篇论文？', answer: '《Attention Is All You Need》，2017 年，谷歌' },
]

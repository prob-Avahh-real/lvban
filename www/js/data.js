/* ============================================================
 * 旅伴 (lvban) — 数据层：路线 / 姿势 / 滤镜 / 建议知识库 / 唠嗑语料
 * 纯数据 + 纯渲染函数，无 DOM、无随机。
 * 新增内容 = 加一行表项，主循环不动。
 * ============================================================ */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else { root.LB = root.LB || {}; root.LB.DATA = mod; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---------------- 路线库 ---------------- */
  /* 注意：坐标为演示用途的近似值，不可作为真实导航依据。 */
  var ROUTES = [
    {
      id: 'beigaofeng',
      name: '北高峰环线',
      area: '杭州 · 灵隐',
      desc: '灵隐起止，经韬光寺上北高峰，越美人峰到石人亭，从白乐桥下山。林荫多、观景台密，适合第一次结伴走。',
      estMin: 150, estKm: 7.8, climbM: 350,
      kind: 'hike',
      waypoints: [
        { name: '灵隐公交站（起点）', lat: 30.2429, lng: 120.0998, el: 30,  tip: '核对补给：水、能量棒、充电宝、头灯。' },
        { name: '灵隐飞来峰入口',     lat: 30.2438, lng: 120.0978, el: 35,  tip: '沿景区北侧步道进山。' },
        { name: '韬光寺',             lat: 30.2446, lng: 120.0940, el: 110, tip: '陡坡开始，脚步放小、用杖借力。' },
        { name: '韬光寺岔口',         lat: 30.2462, lng: 120.0924, el: 165, tip: '岔口右转向上，勿走左转平路。' },
        { name: '北高峰顶',           lat: 30.2495, lng: 120.0889, el: 313, tip: '登顶！财神庙观景台，可休息拍照。', rest: true },
        { name: '北高峰北坡',         lat: 30.2512, lng: 120.0861, el: 290, tip: '开始下坡，注意碎石，重心后坐。' },
        { name: '美人峰',             lat: 30.2524, lng: 120.0830, el: 354, tip: '全程最高点，西望西湖群山。' },
        { name: '美人峰岔口',         lat: 30.2539, lng: 120.0798, el: 300, tip: '左转往石人亭方向。' },
        { name: '石人亭',             lat: 30.2550, lng: 120.0760, el: 260, tip: '石亭歇脚点，适合补水。', rest: true },
        { name: '白乐桥',             lat: 30.2515, lng: 120.0809, el: 140, tip: '下山石板路，护膝慢走。' },
        { name: '灵隐公交站（终点）', lat: 30.2429, lng: 120.0998, el: 30,  tip: '回到起点，拉伸小腿。' }
      ]
    },
    {
      id: 'langdang',
      name: '十里琅珰',
      area: '杭州 · 梅家坞—龙井',
      desc: '梅家坞上十里琅珰山脊，一路茶园与开阔山景，龙井村下山。爬升缓、路程长，适合想走长线的你。',
      estMin: 240, estKm: 10.5, climbM: 420,
      kind: 'hike',
      waypoints: [
        { name: '梅家坞（起点）', lat: 30.2230, lng: 120.0835, el: 40,  tip: '村口有补给点，先装满水。' },
        { name: '琅珰岭入口',     lat: 30.2258, lng: 120.0790, el: 100, tip: '茶园台阶路上山。' },
        { name: '文碧峰',         lat: 30.2295, lng: 120.0752, el: 280, tip: '山脊线开始，视野打开。' },
        { name: '三分叉',         lat: 30.2332, lng: 120.0721, el: 320, tip: '三岔路口，走中间主脊，别下岔谷。' },
        { name: '寿星头',         lat: 30.2370, lng: 120.0690, el: 355, tip: '山脊高点，风大注意保暖。', rest: true },
        { name: '狮峰',           lat: 30.2395, lng: 120.0660, el: 335, tip: '茶田在右侧展开。' },
        { name: '龙井村岔口',     lat: 30.2410, lng: 120.0630, el: 240, tip: '左转下山往龙井村。' },
        { name: '龙井村（终点）', lat: 30.2375, lng: 120.0665, el: 80,  tip: '下山石板路湿滑，注意脚下。' }
      ]
    }
  ];

  /* ---------------- 拍照姿势库 ---------------- */
  /* art 词汇表（poseArt 渲染器只认识这些值）：
     lean: 0=直立, 1=前倾, -1=后仰
     arm:  up=上举, out=张开, hip=叉腰, stick=持杖, hat=扶帽檐, knee=撑膝
     leg:  stand=站立, sit=坐, one=单脚点地, jump=跳跃, crouch=蹲
     prop: none=无, stick=登山杖, hat=帽子, bag=背包 */
  var POSES = [
    { id: 'back-view', scene: 'peak', title: '背影远眺', desc: '把最壮阔的风景留给背影，人站在画面下 1/3。',
      steps: ['站定，双脚与肩同宽', '登山杖斜插身前，背包露出', '头微抬看向远方山脊线'],
      tip: '让拍摄者蹲低 20°，把人拍进山景的层次里。',
      art: { lean: 0, armL: 'stick', armR: 'stick', leg: 'stand', prop: 'stick' } },
    { id: 'sit-rock', scene: 'rock', title: '坐石望山', desc: '路边大石头就是最好的椅子，侧坐显腿长。',
      steps: ['侧身坐在石头边缘', '靠外的手撑在身后', '另一只手搭在膝盖上'],
      tip: '镜头与视线同高，拍出「正在看风景」的松弛感。',
      art: { lean: -1, armL: 'out', armR: 'knee', leg: 'sit', prop: 'none' } },
    { id: 'tree-lean', scene: 'forest', title: '靠树回眸', desc: '肩膀轻靠树干，回头看向镜头，自然不摆拍。',
      steps: ['肩背轻靠树干', '单脚踩在树根上', '回头时下巴微收'],
      tip: '开人像模式虚化背景，树林光斑最出片。',
      art: { lean: -1, armL: 'hip', armR: 'out', leg: 'one', prop: 'none' } },
    { id: 'jump-shot', scene: 'peak', title: '跳跃定格', desc: '山顶最经典的释放动作，连拍总有一张飞的。',
      steps: ['背对风景站好', '倒数 3 声起跳', '双腿后勾、手臂上扬'],
      tip: '用连拍或 10 秒定时，蹲低仰拍跳得更高。',
      art: { lean: 1, armL: 'up', armR: 'up', leg: 'jump', prop: 'none' } },
    { id: 'silhouette', scene: 'peak', title: '剪影逆光', desc: '日出日落前 20 分钟，逆光拍轮廓剪影。',
      steps: ['站在逆光方向的山脊线上', '动作轮廓要夸张（举手、举杖）', '拍摄者对焦天空'],
      tip: '对焦在天空再拉低曝光，轮廓立刻变剪影。',
      art: { lean: 0, armL: 'up', armR: 'stick', leg: 'stand', prop: 'stick' } },
    { id: 'hat-touch', scene: 'forest', title: '手扶帽檐', desc: '低头扶帽檐，遮住疲惫只留氛围感。',
      steps: ['微微低头', '单手搭在帽檐上', '肩膀放松、身体侧转 30°'],
      tip: '拍近景半身，眼神可以不看镜头。',
      art: { lean: 0, armL: 'hat', armR: 'hip', leg: 'stand', prop: 'hat' } },
    { id: 'point-far', scene: 'peak', title: '杖指远方', desc: '登山杖指向远处的山峰，故事感瞬间拉满。',
      steps: ['侧身 45° 站立', '持杖的手臂伸直指向远方', '视线跟着杖尖走'],
      tip: '把杖尖对准画面里最远的山头，构图最平衡。',
      art: { lean: 0, armL: 'out', armR: 'stick', leg: 'stand', prop: 'stick' } },
    { id: 'creek-crouch', scene: 'stream', title: '溪边掬水', desc: '蹲在溪边玩水，拍出清凉和童趣。',
      steps: ['在溪边安全位置蹲下', '双手探向水面', '头微侧、表情放松'],
      tip: '蹲拍视角与水面平齐，注意脚下防滑。',
      art: { lean: 1, armL: 'out', armR: 'out', leg: 'crouch', prop: 'none' } },
    { id: 'arms-open', scene: 'peak', title: '张开双臂', desc: '拥抱山顶的风，比剪刀手高级一百倍。',
      steps: ['面向风景站直', '双臂缓缓打开到最大', '头微仰、深呼吸'],
      tip: '侧光拍摄，手臂线条有光边最好看。',
      art: { lean: -1, armL: 'up', armR: 'up', leg: 'stand', prop: 'none' } },
    { id: 'shoe-tie', scene: 'forest', title: '系鞋带（电影感）', desc: '低头系鞋带的瞬间，比刻意摆拍更像故事。',
      steps: ['单膝跪地或弯腰', '低头处理鞋带', '背包和登山杖自然放在身边'],
      tip: '从侧面拍，把山路纵深带进画面。',
      art: { lean: 1, armL: 'out', armR: 'out', leg: 'crouch', prop: 'bag' } },
    { id: 'step-sit', scene: 'rock', title: '台阶小憩', desc: '坐在台阶上喝水发呆，走累了的真实模样最好看。',
      steps: ['找一处台阶坐下', '水壶举到嘴边', '另一只手肘撑在膝盖上'],
      tip: '从斜前方拍，显腿长还不做作。',
      art: { lean: 0, armL: 'knee', armR: 'up', leg: 'sit', prop: 'bag' } },
    { id: 'trail-walk', scene: 'forest', title: '林间行走', desc: '让同伴拍你从林间走来的动态，自然的行进感。',
      steps: ['从远处向镜头走来', '步伐放慢一半', '眼神看路或看两侧风景'],
      tip: '连拍几张，选脚刚好离地的那一张。',
      art: { lean: 1, armL: 'out', armR: 'stick', leg: 'one', prop: 'stick' } }
  ];

  var SCENES = { peak: '山顶', forest: '森林', stream: '溪边', rock: '石径' };
  var FRAMINGS = [
    { id: 'lower-third', label: '人放下 1/3', hint: '天空和山景占上 2/3' },
    { id: 'center',      label: '居中对称',   hint: '林荫道、台阶最合适' },
    { id: 'rule-third',  label: '三分线交点', hint: '人放在左/右三分线交点' },
    { id: 'full',        label: '近景特写',   hint: '表情和装备细节' }
  ];
  var ACTIONS = ['眺望远方', '回眸一笑', '大步行走', '低头沉思', '举起登山杖', '喝水小憩'];
  var PROPS = ['登山杖', '遮阳帽', '双肩包', '水壶', '不用道具'];

  /* ---------------- 滤镜 ---------------- */
  var FILTERS = [
    { id: 'none',   label: '原片', css: '', beauty: false },
    { id: 'fresh',  label: '自然', css: 'brightness(1.06) contrast(1.02) saturate(1.08)', beauty: false },
    { id: 'glow',   label: '提亮', css: 'brightness(1.15) saturate(1.05)', beauty: false },
    { id: 'warm',   label: '暖阳', css: 'sepia(0.12) saturate(1.15) brightness(1.08) hue-rotate(-8deg)', beauty: false },
    { id: 'forest', label: '森林', css: 'saturate(1.25) contrast(1.06) hue-rotate(6deg) brightness(0.96)', beauty: false },
    { id: 'bw',     label: '黑白', css: 'grayscale(1) contrast(1.08)', beauty: false },
    { id: 'soft',   label: '美颜', css: 'brightness(1.08) saturate(1.05) contrast(0.96) blur(0.8px)', beauty: true }
  ];

  /* ---------------- 省力 / 求助知识库 ---------------- */
  /* 体力建议按疲劳区间给出；救助流程是固定步骤，确定性输出。 */
  var ADVICE = {
    easy: [
      '节奏很好，保持这个速度，心率别超过 140 能走得更远。',
      '趁状态好多补充几口水，等口渴再喝就晚了。',
      '可以稍微加快一点，把爬坡留到体力好的时候。'
    ],
    ok: [
      '进入适中区间了。试着把步幅缩小、步频加快一点，小腿负担会小很多。',
      '每 40 分钟停下来喝 3 口水，别一次性猛灌。',
      '下坡时重心后坐、膝盖微屈，把冲击分给大腿肌肉。'
    ],
    hard: [
      '有点吃力了。用登山杖可以省下 20~30% 的腿部力量，没杖就找根树枝。',
      '把呼吸调成「鼻吸口呼、两步一吸」，乱喘会更快累。',
      '找个背风处坐下歇 3 分钟，卸下背包，喝几口水、吃块能量棒。',
      '减小步幅、放慢三成速度，宁可慢一点，别把体力烧干。'
    ],
    limit: [
      '到极限区间了：立刻停下，找安全、背风的位置坐下，先稳住呼吸。',
      '先补水，再吃点含糖的（能量胶、巧克力），10 分钟内别再动。',
      '坐下后不要立刻闭眼，保持清醒，观察自己 10 分钟。',
      '如果 10 分钟后没有好转，评估下撤：原路返回永远比硬撑到终点安全。',
      '体感非常差时，长按 SOS 按钮，把定位和状态发给信任的人。'
    ]
  };

  /* SOS 冷静流程：五步，确定性文案 */
  var SOS_FLOW = [
    { t: '先稳住', d: '坐下或靠住稳固处，做 5 次深慢呼吸（吸 4 秒、呼 6 秒），先别急着行动。' },
    { t: '自检一遍', d: '有没有受伤？冷吗？渴吗？头晕吗？把身体状态记下来，能走还是不能走。' },
    { t: '确认位置', d: '打开定位：记录经纬度、海拔、时间，以及你上一步经过的路线点。' },
    { t: '发出求助', d: '把下面的求助卡发给信任的人，或直接拨打急救电话 120 / 景区救援。' },
    { t: '保存体力', d: '原地等待：穿暖、躲风、少量多次补水，手机开省电模式，每 30 分钟定一次位。' }
  ];

  /* ---------------- 唠嗑 mock 语料 ---------------- */
  /* intent 命中 → 用状态拼回复；fallback 闲聊确定性选择。 */
  var CHAT_INTENTS = [
    { keys: ['累', '好累', '走不动', '疲惫', '没力气'],
      on: function (s) {
        var z = s.zone ? s.zone.label : '适中';
        return '听出来了，现在体力「' + z + '」区间。' + (s.advice || '先放慢两步，深呼吸调一调。');
      } },
    { keys: ['还有多远', '多远', '什么时候到', '快到了吗'],
      on: function (s) { return s.remainText || '我在帮你盯着路线，马上告诉你还有多远。'; } },
    { keys: ['在哪', '到哪里了', '位置'],
      on: function (s) { return s.progressText || '我们正在路线上，方位我来盯着。'; } },
    { keys: ['方向', '往哪走', '怎么走', '哪边走'],
      on: function (s) { return s.dirText || '跟着路线的方向走，岔口我会提前提醒。'; } },
    { keys: ['日落', '天黑', '天快黑'],
      on: function (s) { return s.sunsetText || '天黑前我会提前一小时提醒你。'; } },
    { keys: ['休息', '歇', '休息点', '哪里歇'],
      on: function (s) { return s.restText || '按体力节奏，我每 2.5 公里会给你安排一个休息点。'; } },
    { keys: ['水', '渴', '喝水', '补水'],
      on: function (s) { return '喝三口、含一下再咽。我每 45 分钟会提醒你一次补水。'; } },
    { keys: ['饿', '吃', '补给'],
      on: function (s) { return '先吃快碳：能量胶、坚果、巧克力都行，别等低血糖。'; } },
    { keys: ['加油', '打气', '鼓励'],
      on: function (s) { return s.encourage || '慢慢来，路是一步步走出来的，我在呢。'; } },
    { keys: ['无聊', '没意思', '烦'],
      on: function (s) { return s.story || '给你讲个山里的：据说这条路上有一块会唱歌的石头，其实是风过石缝的声音。'; } },
    { keys: ['笑话', '段子', '逗我'],
      on: function (s) {
        var jokes = [
          '登山鞋为什么哭了？因为山路太「苦」了。',
          '为什么爬山的人不吵架？因为缺氧，吵不动。',
          '水和石头打架谁赢？石头，因为「水滴石穿」要一千年，太慢了。'
        ];
        return jokes[hashText('joke' + (s.msg || '')) % jokes.length];
      } },
    { keys: ['拍照', '照片', '怎么拍', '拍照姿势', '姿势'],
      on: function (s) { return '去「拍照」页看看，我按场景给你准备了姿势卡，山顶、森林、溪边都有。'; } },
    { keys: ['天气', '下雨', '会下雨吗'],
      on: function (s) { return '离线模式没有实时天气数据。出发前查一次，山里天气变得快，雨具要随身。'; } },
    { keys: ['冷', '凉', '风大'],
      on: function (s) { return '海拔每升 100 米降约 0.6 度，山脊风大，抓绒或冲锋衣穿上。'; } },
    { keys: ['危险', '害怕', '安全吗'],
      on: function (s) { return '我盯着三件事：偏航、体力和天黑。有异常我会先提醒，真遇到情况长按 SOS。'; } },
    { keys: ['求助', '救援', 'SOS', '求救'],
      on: function (s) { return '长按 SOS 按钮，跟着五步冷静流程走：稳住 → 自检 → 定位 → 求助 → 保存体力。'; } },
    { keys: ['你好', '嗨', '在吗'],
      on: function (s) { return '在呢。路线我盯着，你想聊什么都行。'; } },
    { keys: ['谢谢', '谢啦'],
      on: function (s) { return '客气啥，安全到终点最重要。'; } }
  ];
  var CHAT_FALLBACK = [
    '听到了。继续走，我把路线和体力都盯着。',
    '嗯，你说，我听着呢。',
    '这事儿啊……山里待久了，我觉得慢慢来准没错。',
    '边走边说，呼吸稳着点，别说话岔了气。'
  ];

  /* ---------------- 角度 / 光线建议 ---------------- */
  var ANGLE_TIPS = {
    front: '现在是顺光方向：人脸朝向太阳方向拍，肤色最干净，但眼睛容易眯。',
    back:  '现在是逆光方向：适合拍剪影，对焦天空、压低曝光。',
    side:  '现在是侧光方向：五官和山景层次感最强，人脸朝光线来向转 30°。'
  };

  /* ---------------- 纯函数：确定性哈希 / 渲染 ---------------- */
  function hashText(s) {
    var h = 5381, i;
    for (i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; }
    return h;
  }

  /* 姿势卡 SVG 渲染器：火柴人 + 道具，手绘线条（纯函数，输入决定输出） */
  function wobble(pts, amp) {
    /* 给折线加轻微抖动 → 手绘感 */
    var out = [], i, p, x, y;
    for (i = 0; i < pts.length; i++) {
      p = pts[i];
      x = p[0] + ((i * 7 + p[1]) % 3 - 1) * amp;
      y = p[1] + ((i * 11 + p[0]) % 3 - 1) * amp;
      out.push((i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1));
    }
    return out.join(' ');
  }

  function poseArt(pose) {
    var a = pose.art || {};
    var legs = '', arms = '', torso = '', head = '', prop = '';
    var hipX = 50, hipY = 78, neckX = 50, neckY = 46, headY = 34;

    /* 躯干倾斜 */
    if (a.lean === 1) { neckX += 10; neckY -= 2; }
    if (a.lean === -1) { neckX -= 8; neckY += 2; }

    /* 头 */
    var hx = neckX, hy = neckY - 10;
    head = '<circle cx="' + hx + '" cy="' + hy + '" r="8.5" fill="none" stroke="#26392F" stroke-width="2.4"/>';
    if (a.prop === 'hat') {
      head += '<path d="M' + (hx - 13) + ' ' + (hy - 4) + ' L' + (hx + 13) + ' ' + (hy - 4) + ' L' + (hx + 6) + ' ' + (hy - 11) + ' L' + (hx - 6) + ' ' + (hy - 11) + ' Z" fill="none" stroke="#26392F" stroke-width="2.2"/>';
    }
    torso = '<path d="' + wobble([[hipX, hipY], [neckX, neckY]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="3"/>';

    /* 腿 */
    var lx = hipX - 7, rx = hipX + 7;
    if (a.leg === 'stand') {
      legs = '<path d="' + wobble([[hipX, hipY], [hipX - 8, 112], [hipX - 10, 122]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>' +
             '<path d="' + wobble([[hipX, hipY], [hipX + 8, 112], [hipX + 10, 122]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>';
    } else if (a.leg === 'one') {
      legs = '<path d="' + wobble([[hipX, hipY], [hipX - 6, 106], [hipX - 14, 122]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>' +
             '<path d="' + wobble([[hipX, hipY], [hipX + 10, 100], [hipX + 8, 112]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>';
    } else if (a.leg === 'jump') {
      legs = '<path d="' + wobble([[hipX, hipY], [hipX - 10, 96], [hipX - 12, 78]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>' +
             '<path d="' + wobble([[hipX, hipY], [hipX + 10, 96], [hipX + 12, 78]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>';
    } else if (a.leg === 'sit') {
      legs = '<path d="' + wobble([[hipX, hipY], [hipX - 6, 92], [hipX - 18, 94]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>' +
             '<path d="' + wobble([[hipX, hipY], [hipX + 6, 96], [hipX + 16, 104]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>';
    } else if (a.leg === 'crouch') {
      legs = '<path d="' + wobble([[hipX, hipY], [hipX - 8, 88], [hipX - 14, 96]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>' +
             '<path d="' + wobble([[hipX, hipY], [hipX + 8, 88], [hipX + 14, 96]], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.6"/>';
    }

    /* 手臂 */
    function arm(sx, sy, kind, dir) {
      var ex, mid;
      if (kind === 'up') { mid = [sx + dir * 10, sy - 22]; ex = [sx + dir * 16, sy - 40]; }
      else if (kind === 'out') { mid = [sx + dir * 22, sy - 4]; ex = [sx + dir * 38, sy - 8]; }
      else if (kind === 'hip') { mid = [sx + dir * 12, sy + 8]; ex = [sx + dir * 8, sy + 20]; }
      else if (kind === 'hat') { mid = [sx + dir * 4, sy - 26]; ex = [hx + dir * 10, hy - 6]; }
      else if (kind === 'stick') { mid = [sx + dir * 14, sy - 14]; ex = [sx + dir * 10, sy - 34]; }
      else if (kind === 'knee') { mid = [sx + dir * 14, sy + 16]; ex = [sx + dir * 16, sy + 34]; }
      else { mid = [sx + dir * 16, sy + 4]; ex = [sx + dir * 26, sy + 10]; }
      return '<path d="' + wobble([[sx, sy], mid, ex], 1.2) + '" fill="none" stroke="#26392F" stroke-width="2.4"/>';
    }
    arms = arm(neckX, neckY + 8, a.armL || 'out', -1) + arm(neckX, neckY + 8, a.armR || 'out', 1);

    /* 道具 */
    if (a.prop === 'stick' && (a.armL === 'stick' || a.armR === 'stick')) {
      var sdir = a.armR === 'stick' ? 1 : -1;
      prop = '<path d="' + wobble([[neckX + sdir * 10, neckY - 26], [neckX + sdir * 16, 118], [neckX + sdir * 14, 124]], 1) + '" fill="none" stroke="#E07A3F" stroke-width="2.6"/>';
    }
    if (a.prop === 'bag') {
      prop += '<rect x="' + (neckX - 16) + '" y="' + (neckY + 10) + '" width="32" height="26" rx="7" fill="none" stroke="#3D6B52" stroke-width="2.2"/>';
    }

    return '<svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg">' +
      '<ellipse cx="50" cy="124" rx="34" ry="5" fill="none" stroke="#8FB59A" stroke-width="1.6"/>' +
      torso + legs + arms + head + prop + '</svg>';
  }

  /* 创意姿势组合：确定性（同 seed 同卡） */
  function poseCombo(seed) {
    var h = hashText('combo|' + seed);
    var scene = Object.keys(SCENES)[h % 4];
    var framing = FRAMINGS[(h >> 2) % FRAMINGS.length];
    var action = ACTIONS[(h >> 4) % ACTIONS.length];
    var prop = PROPS[(h >> 6) % PROPS.length];
    return {
      scene: SCENES[scene], framing: framing, action: action, prop: prop,
      text: SCENES[scene] + ' · ' + framing.label + '：' + action + '，' +
            (prop === '不用道具' ? '手上自然放松。' : '带上' + prop + '。') +
            '（提示：' + framing.hint + '）'
    };
  }

  return {
    ROUTES: ROUTES, POSES: POSES, SCENES: SCENES, FRAMINGS: FRAMINGS,
    ACTIONS: ACTIONS, PROPS: PROPS,
    FILTERS: FILTERS, ADVICE: ADVICE, SOS_FLOW: SOS_FLOW,
    CHAT_INTENTS: CHAT_INTENTS, CHAT_FALLBACK: CHAT_FALLBACK,
    ANGLE_TIPS: ANGLE_TIPS,
    hashText: hashText, poseArt: poseArt, poseCombo: poseCombo
  };
});

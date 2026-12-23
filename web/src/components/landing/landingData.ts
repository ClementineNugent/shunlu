export const APK_URL = '/shunlu.apk';
export const GITHUB_URL = 'https://github.com/baijl9924/shunlu';
export const RELEASE_URL = 'https://github.com/baijl9924/shunlu/releases/tag/apk-latest';

export type HeroRow = {
  id: string;
  title: string;
  address: string;
  status: 'pending' | 'reported' | 'processing' | 'fixed';
  thumb: string;
  color: string;
};

export const FALLBACK_HERO_ROWS: HeroRow[] = [
  { id: 'f1', title: '盲道砖大面积碎裂中断', address: '朝阳区前进大街 · 盲道断头或损坏', status: 'fixed', thumb: '/screenshots/thumb-barrier.webp', color: '' },
  { id: 'f2', title: '共享单车与私家车占压盲道', address: '朝阳区修正路 · 盲道被占用', status: 'pending', thumb: '', color: '#dce6f5' },
  { id: 'f3', title: '人行横道缘石坡道高差过大', address: '南关区人民大街 · 坡道过陡或破损', status: 'reported', thumb: '', color: '#e8dfd0' },
  { id: 'f4', title: '过街天桥楼梯缺少无障碍扶手', address: '宽城区铁北二路 · 缺少无障碍扶手', status: 'reported', thumb: '', color: '#dfe7dd' },
  { id: 'f5', title: '施工围挡封堵人行盲道入口', address: '绿园区西安大路 · 施工未设通道', status: 'fixed', thumb: '', color: '#e5e7eb' },
];

export const APP_FRAME_ROWS = [
  { abbr: '朝', tone: '1', place: '朝阳区 · 前进大街', subject: '盲道砖大面积碎裂中断', status: '已整改', cls: 'is-done', age: '2天前' },
  { abbr: '朝', tone: '3', place: '朝阳区 · 修正路', subject: '共享单车占压盲道', status: '待反映', cls: '', age: '14分' },
  { abbr: '南', tone: '4', place: '南关区 · 人民大街', subject: '缘石坡道高差过大', status: '已反映', cls: 'is-you', age: '3时' },
  { abbr: '宽', tone: '2', place: '宽城区 · 铁北二路', subject: '过街天桥缺少扶手', status: '已反映', cls: 'is-you', age: '6时' },
  { abbr: '绿', tone: '5', place: '绿园区 · 西安大路', subject: '施工围挡占压盲道', status: '已整改', cls: 'is-done', age: '1天前' },
  { abbr: '二', tone: '1', place: '二道区 · 吉林大路', subject: '无障碍坡道出口破损', status: '待反映', cls: '', age: '1天前' },
  { abbr: '南', tone: '3', place: '南关区 · 自由大路', subject: '井盖沉降导致盲道错台', status: '待反映', cls: '', age: '2天前' },
  { abbr: '朝', tone: '4', place: '朝阳区 · 卫星路', subject: '人行通道立柱间距过窄', status: '已反映', cls: 'is-you', age: '3天前' },
  { abbr: '净', tone: '2', place: '净月区 · 生态大街', subject: '地铁口无障碍电梯停运', status: '已整改', cls: 'is-done', age: '4天前' },
  { abbr: '朝', tone: '5', place: '朝阳区 · 硅谷大街', subject: '商业体入口台阶无坡道', status: '待反映', cls: '', age: '5天前' },
];

export const CAPABILITY_GROUPS = [
  [
    {
      title: '出门前查「这一路顺不顺」',
      desc: '输入目的地自动画步行路线，高亮沿途未整改路障，按轮椅、视障与婴儿车需求语音播报绕行提醒。',
      seed: '11',
      hrefPath: '',
      img: '/screenshots/01-map.png',
      alt: '顺路动态无障碍地图与沿途路况排查界面',
    },
    {
      title: '识别路障、防重拍并自动打码',
      desc: 'qwen3-vl-plus 识别 9 类问题并自动马赛克人脸车牌，50 米内自动提醒同位置「我也遇到」避免重复标点。',
      seed: '22',
      hrefPath: '/capture',
      img: '/screenshots/02-ai-blur.png',
      alt: '顺路 AI 视觉识别与自动打码确认界面',
    },
  ],
  [
    {
      title: '12345 反映与 AI 对比验真',
      desc: '自动援引《无障碍环境建设法》生成反映文本，路人复查时 AI 前后对比原图与新照，确认清理即标「AI 核验已整改」。',
      seed: '33',
      hrefPath: '',
      img: '/screenshots/03-detail-12345.png',
      alt: '顺路问题详情页、语音播报与 12345 反映文本界面',
    },
    {
      title: '导出城市无障碍体检报告',
      desc: '按城市与区县计算健康度评分并生成 3 条 AI 整改建议，支持语音听报告、存长图与导出 PDF。',
      seed: '44',
      hrefPath: '/report',
      img: '/screenshots/04-report.png',
      alt: '顺路城市无障碍体检报告与整改建议界面',
    },
  ],
] as const;

export const FAQ_ITEMS = [
  {
    q: '不注册账号可以直接体验吗？',
    a: '可以。网页版自动开启游客浏览，拍照页内置示例图，15 秒可试玩视觉识别、自动打码、手动补涂与 12345 文本预览，且不会写入公共地图。',
  },
  {
    q: '拍到路人人脸、车牌或从相册上传历史照片安全吗？',
    a: '相册照片仅在本机读取拍摄坐标方便准确落点，上传与服务端处理全程抹除 EXIF 并自动打码人脸车牌；手动补涂仅回传坐标由服务端叠加在审核原图上，举报人姓名与电话也只存于本机。',
  },
  {
    q: '如何确认一处路障是真的修好了？',
    a: '路人现场拍照或从相册上传复查照后，AI 会把原问题照和复查照并排对比验真，确认障碍已清理即打上「AI 核验已整改」标记，防止刷分作假。',
  },
  {
    q: '出门前怎么快速知道一路顺不顺？',
    a: '在地图搜索栏选好起点和目的地，点「查沿途顺不顺」即可画出步行路线并高亮沿途未整改路障，支持按轮椅、视障、婴儿车切换关注重点并一键语音播报。',
  },
  {
    q: '为什么安卓安装时系统提示未知来源？',
    a: '项目为高校纯公益开源作品，暂未上架商业商店；安装包采用固定正式签名，允许安装后支持版本检测与直接覆盖升级。',
  },
] as const;

export const PIPELINE_DIAGRAM = JSON.stringify({
  layout: 'lanes',
  curve: 'curve',
  ground: 'dots',
  alt: '现场照片经由 qwen3-vl-plus 并行完成 EXIF 清除与打码、9 类分级与 50 米防重复标上地图、生成 12345 规范反映文书，最终汇入 AI 前后对比复查与出行路线预警。',
  input: { label: '现场照片', icon: 'ui:camera', meta: '1000px' },
  core: { label: 'qwen3-vl-plus', icon: 'ui:cpu' },
  lanes: [
    { label: '隐私打码', icon: 'ui:shield', meta: 'sharp' },
    { label: '聚合与路线', icon: 'ui:map-pin', meta: '防重复' },
    { label: '12345 文书', icon: 'ui:file-text', meta: 'qwen-plus' },
  ],
  output: { label: 'AI 对比验真', icon: 'ui:circle-check-big', done: true },
});

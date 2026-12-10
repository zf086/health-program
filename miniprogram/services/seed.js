/**
 * 演示数据（本地 Mock 模式使用）
 *
 * 营养数值按"每份"给出，份量标注在 portion 字段，
 * 数据参考常见食堂菜品的估算值，正式上线应由食堂营养师核定。
 */

const CATEGORIES = ['主食', '荤菜', '素菜', '汤羹', '水果', '饮品', '蛋奶']

const ALLERGEN_OPTIONS = ['花生', '大豆', '牛奶', '鸡蛋', '小麦', '鱼', '虾', '坚果']

const DISHES = [
  { id: 'd01', name: '米饭', category: '主食', portion: '1碗(150g)', kcal: 174, protein: 3.9, fat: 0.5, carb: 38.9, sodium: 2, emoji: '🍚', image: '', allergens: [] },
  { id: 'd02', name: '杂粮饭', category: '主食', portion: '1碗(150g)', kcal: 165, protein: 4.5, fat: 1.2, carb: 34.0, sodium: 3, emoji: '🍚', image: '', allergens: [] },
  { id: 'd03', name: '馒头', category: '主食', portion: '1个(100g)', kcal: 223, protein: 7.0, fat: 1.1, carb: 47.0, sodium: 120, emoji: '🍞', image: '', allergens: ['小麦'] },
  { id: 'd04', name: '鲜肉包子', category: '主食', portion: '1个(80g)', kcal: 180, protein: 7.0, fat: 6.0, carb: 25.0, sodium: 300, emoji: '🥟', image: '', allergens: ['小麦'] },
  { id: 'd05', name: '小米粥', category: '汤羹', portion: '1碗(250ml)', kcal: 115, protein: 3.0, fat: 1.0, carb: 23.0, sodium: 5, emoji: '🥣', image: '', allergens: [] },
  { id: 'd06', name: '水煮鸡蛋', category: '蛋奶', portion: '1个(50g)', kcal: 72, protein: 6.3, fat: 4.8, carb: 0.6, sodium: 70, emoji: '🥚', image: '', allergens: ['鸡蛋'] },
  { id: 'd07', name: '牛奶', category: '蛋奶', portion: '1盒(250ml)', kcal: 135, protein: 8.0, fat: 4.5, carb: 12.0, sodium: 105, emoji: '🥛', image: '', allergens: ['牛奶'] },
  { id: 'd08', name: '豆浆', category: '饮品', portion: '1杯(300ml)', kcal: 93, protein: 6.0, fat: 3.0, carb: 10.0, sodium: 15, emoji: '🥤', image: '', allergens: ['大豆'] },
  { id: 'd09', name: '红烧肉', category: '荤菜', portion: '1份(120g)', kcal: 320, protein: 18.0, fat: 26.0, carb: 6.0, sodium: 620, emoji: '🍖', image: '', allergens: ['大豆'] },
  { id: 'd10', name: '清蒸鲈鱼', category: '荤菜', portion: '1份(150g)', kcal: 165, protein: 28.0, fat: 5.0, carb: 1.0, sodium: 380, emoji: '🐟', image: '', allergens: ['鱼'] },
  { id: 'd11', name: '香菇滑鸡', category: '荤菜', portion: '1份(150g)', kcal: 210, protein: 24.0, fat: 10.0, carb: 5.0, sodium: 520, emoji: '🍗', image: '', allergens: [] },
  { id: 'd12', name: '番茄炒蛋', category: '荤菜', portion: '1份(180g)', kcal: 195, protein: 11.0, fat: 13.0, carb: 8.0, sodium: 420, emoji: '🍅', image: '', allergens: ['鸡蛋'] },
  { id: 'd13', name: '麻婆豆腐', category: '素菜', portion: '1份(200g)', kcal: 230, protein: 14.0, fat: 16.0, carb: 8.0, sodium: 780, emoji: '🌶', image: '', allergens: ['大豆'] },
  { id: 'd14', name: '清炒时蔬', category: '素菜', portion: '1份(200g)', kcal: 88, protein: 3.0, fat: 5.0, carb: 8.0, sodium: 320, emoji: '🥬', image: '', allergens: [] },
  { id: 'd15', name: '蒜蓉西兰花', category: '素菜', portion: '1份(200g)', kcal: 105, protein: 6.0, fat: 5.0, carb: 9.0, sodium: 280, emoji: '🥦', image: '', allergens: [] },
  { id: 'd16', name: '凉拌黄瓜', category: '素菜', portion: '1份(120g)', kcal: 45, protein: 1.0, fat: 3.0, carb: 4.0, sodium: 350, emoji: '🥒', image: '', allergens: [] },
  { id: 'd17', name: '紫菜蛋花汤', category: '汤羹', portion: '1碗(250ml)', kcal: 62, protein: 4.0, fat: 2.5, carb: 5.0, sodium: 480, emoji: '🍲', image: '', allergens: ['鸡蛋'] },
  { id: 'd18', name: '冬瓜排骨汤', category: '汤羹', portion: '1碗(250ml)', kcal: 135, protein: 9.0, fat: 8.0, carb: 4.0, sodium: 520, emoji: '🍲', image: '', allergens: [] },
  { id: 'd19', name: '苹果', category: '水果', portion: '1个(200g)', kcal: 104, protein: 0.5, fat: 0.3, carb: 27.0, sodium: 2, emoji: '🍎', image: '', allergens: [] },
  { id: 'd20', name: '香蕉', category: '水果', portion: '1根(120g)', kcal: 107, protein: 1.4, fat: 0.4, carb: 26.0, sodium: 1, emoji: '🍌', image: '', allergens: [] },
  { id: 'd21', name: '宫保鸡丁', category: '荤菜', portion: '1份(150g)', kcal: 245, protein: 22.0, fat: 13.0, carb: 9.0, sodium: 560, emoji: '🥜', image: '', allergens: ['花生', '大豆'] },
  { id: 'd22', name: '虾仁滑蛋', category: '荤菜', portion: '1份(150g)', kcal: 190, protein: 24.0, fat: 9.0, carb: 3.0, sodium: 420, emoji: '🍤', image: '', allergens: ['虾', '鸡蛋'] }
]

/** 每日三餐的菜谱模板 */
const MEALS = [
  {
    type: 'breakfast',
    label: '早餐',
    deadline: '08:30',
    maxCount: 60,
    dishIds: ['d05', 'd06', 'd04', 'd08', 'd07', 'd03']
  },
  {
    type: 'lunch',
    label: '午餐',
    deadline: '11:00',
    maxCount: 80,
    dishIds: ['d01', 'd09', 'd10', 'd11', 'd12', 'd21', 'd14', 'd15', 'd13', 'd17', 'd16', 'd19']
  },
  {
    type: 'dinner',
    label: '晚餐',
    deadline: '17:30',
    maxCount: 80,
    dishIds: ['d02', 'd11', 'd22', 'd14', 'd18', 'd13', 'd20', 'd16']
  }
]

const MEAL_LABEL = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' }

/** 历史演示订单的菜品组合（仅本地 Mock 使用，用来让统计图表有数据） */
const DEMO_MEALS = {
  breakfast: [
    ['d05', 'd06', 'd04'],
    ['d07', 'd03', 'd06'],
    ['d08', 'd04', 'd06']
  ],
  lunch: [
    ['d01', 'd11', 'd14', 'd17'],
    ['d01', 'd10', 'd15', 'd16'],
    ['d02', 'd12', 'd13', 'd19'],
    ['d01', 'd09', 'd14', 'd17']
  ],
  dinner: [
    ['d02', 'd11', 'd18'],
    ['d02', 'd22', 'd14'],
    ['d02', 'd13', 'd16'],
    ['d02', 'd11', 'd20']
  ]
}

const DEFAULT_PROFILE = {
  gender: 'male',
  age: 30,
  height: 170,
  weight: 65,
  activity: 'light',
  allergens: []
}

const USERS = [
  {
    openid: 'mock_staff_01',
    role: 'staff',
    name: '张晓',
    dept: '研发部',
    gender: 'male',
    age: 30,
    height: 172,
    weight: 68,
    activity: 'light',
    allergens: ['花生']
  },
  {
    openid: 'mock_admin_01',
    role: 'admin',
    name: '李管理',
    dept: '行政部',
    gender: 'female',
    age: 34,
    height: 162,
    weight: 55,
    activity: 'light',
    allergens: []
  }
]

module.exports = {
  CATEGORIES,
  ALLERGEN_OPTIONS,
  DISHES,
  MEALS,
  MEAL_LABEL,
  DEMO_MEALS,
  DEFAULT_PROFILE,
  USERS
}

/**
 * 常见中餐食物库（营养成分来自《中国食物成分表》第 6 版 & USDA FoodData Central，按 100g 可食部换算到标准分量）。
 * 每条食物给出"标准分量"（如 米饭 = 一碗 150g）及该分量下的热量/蛋白/脂肪/碳水。
 */

export type FoodCategory = '主食' | '面食' | '肉类' | '家常菜' | '鱼虾' | '蛋奶' | '豆制品' | '蔬菜' | '菌菇' | '水果' | '坚果' | '汤羹' | '饮品' | '零食' | '调料';

export interface FoodItem {
  key: string;
  name: string;
  /** 标准分量描述，如 "1 碗（150g）"、"1 个（约 60g）"、"1 份（100g）" */
  portion: string;
  /** 标准分量下的可食部克数（估算用） */
  grams: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  category: FoodCategory;
  hint?: string;
}

export const FOODS: FoodItem[] = [
  // ===== 主食 =====
  { key: 'rice_bowl', name: '米饭', portion: '1 碗（150g）', grams: 150, calories: 174, protein: 3.8, fat: 0.5, carbs: 38.1, category: '主食' },
  { key: 'rice_small', name: '小半碗米饭', portion: '0.5 碗（75g）', grams: 75, calories: 87, protein: 1.9, fat: 0.25, carbs: 19.1, category: '主食' },
  { key: 'brown_rice', name: '糙米饭', portion: '1 碗（150g）', grams: 150, calories: 165, protein: 3.8, fat: 1.4, carbs: 33.1, category: '主食' },
  { key: 'sweet_potato', name: '蒸红薯', portion: '1 个（150g）', grams: 150, calories: 129, protein: 2.4, fat: 0.4, carbs: 30.2, category: '主食' },
  { key: 'potato_boiled', name: '煮土豆', portion: '1 个（150g）', grams: 150, calories: 113, protein: 2.7, fat: 0.3, carbs: 26.4, category: '主食' },
  { key: 'taro', name: '蒸芋头', portion: '1 个（120g）', grams: 120, calories: 96, protein: 1.9, fat: 0.1, carbs: 22.7, category: '主食' },
  { key: 'corn_ear', name: '玉米', portion: '1 根（200g，可食部120g）', grams: 120, calories: 106, protein: 3.3, fat: 1.2, carbs: 22.8, category: '主食' },
  { key: 'oatmeal', name: '燕麦粥', portion: '1 碗（250g）', grams: 250, calories: 108, protein: 4.8, fat: 2.5, carbs: 17.5, category: '主食', hint: '即食燕麦干重约 40g，煮后约 250g' },
  { key: 'millet_porridge', name: '小米粥', portion: '1 碗（300g）', grams: 300, calories: 108, protein: 3.0, fat: 0.6, carbs: 22.2, category: '主食' },
  { key: 'veg_rice_porridge', name: '蔬菜白米粥', portion: '1 碗（300g）', grams: 300, calories: 96, protein: 2.6, fat: 0.5, carbs: 19.8, category: '主食' },
  { key: 'beef_guokui', name: '锅盔（牛肉）', portion: '1 个（150g）', grams: 150, calories: 420, protein: 13.0, fat: 14.0, carbs: 60.0, category: '主食' },
  { key: 'pork_guokui', name: '锅盔（猪肉）', portion: '1 个（150g）', grams: 150, calories: 450, protein: 11.5, fat: 17.5, carbs: 60.0, category: '主食' },
  { key: 'scallion_pancake', name: '葱油饼', portion: '1 张（150g）', grams: 150, calories: 495, protein: 9.5, fat: 20.0, carbs: 65.0, category: '主食' },

  // ===== 面食 =====
  { key: 'mantou', name: '白馒头', portion: '1 个（约 100g）', grams: 100, calories: 223, protein: 7.0, fat: 1.1, carbs: 47.0, category: '面食' },
  { key: 'baozi_meat', name: '肉包', portion: '1 个（约 80g）', grams: 80, calories: 202, protein: 7.2, fat: 6.0, carbs: 29.2, category: '面食' },
  { key: 'baozi_veg', name: '菜包', portion: '1 个（约 80g）', grams: 80, calories: 156, protein: 5.6, fat: 3.2, carbs: 26.8, category: '面食' },
  { key: 'steamed_bread', name: '花卷', portion: '1 个（约 70g）', grams: 70, calories: 150, protein: 4.5, fat: 1.2, carbs: 31.2, category: '面食' },
  { key: 'noodles_soup', name: '汤面（素）', portion: '1 碗（干面80g）', grams: 250, calories: 280, protein: 8.0, fat: 2.5, carbs: 57.5, category: '面食' },
  { key: 'noodles_fried', name: '炒面', portion: '1 份（干面100g）', grams: 280, calories: 460, protein: 14.0, fat: 14.0, carbs: 68.0, category: '面食' },
  { key: 'dumpling_pork', name: '猪肉饺子', portion: '10 个（干面皮100g）', grams: 250, calories: 510, protein: 18.0, fat: 18.0, carbs: 63.0, category: '面食' },
  { key: 'dumpling_veg', name: '素饺子', portion: '10 个（干面皮100g）', grams: 250, calories: 400, protein: 12.0, fat: 8.0, carbs: 60.0, category: '面食' },
  { key: 'bread_slice', name: '全麦吐司', portion: '1 片（约 30g）', grams: 30, calories: 75, protein: 3.0, fat: 1.0, carbs: 14.0, category: '面食' },
  { key: 'bread_white', name: '白吐司', portion: '1 片（约 30g）', grams: 30, calories: 85, protein: 2.5, fat: 1.5, carbs: 16.5, category: '面食' },

  // ===== 肉类 =====
  { key: 'pork_lean', name: '瘦猪肉', portion: '1 份（100g）', grams: 100, calories: 143, protein: 20.3, fat: 6.2, carbs: 1.5, category: '肉类' },
  { key: 'pork_streak', name: '五花肉', portion: '1 份（100g）', grams: 100, calories: 397, protein: 13.6, fat: 37.0, carbs: 2.4, category: '肉类' },
  { key: 'pork_chop', name: '红烧排骨', portion: '1 份（150g）', grams: 150, calories: 315, protein: 17.5, fat: 22.5, carbs: 9.0, category: '肉类' },
  { key: 'beef_lean', name: '瘦牛肉', portion: '1 份（100g）', grams: 100, calories: 125, protein: 19.9, fat: 4.2, carbs: 2.0, category: '肉类' },
  { key: 'beef_stew', name: '炖牛肉', portion: '1 份（150g）', grams: 150, calories: 220, protein: 28.5, fat: 8.0, carbs: 4.5, category: '肉类' },
  { key: 'chicken_breast', name: '鸡胸肉', portion: '1 份（100g）', grams: 100, calories: 133, protein: 19.4, fat: 5.0, carbs: 2.5, category: '肉类' },
  { key: 'chicken_leg', name: '鸡腿', portion: '1 个（150g，可食部100g）', grams: 100, calories: 181, protein: 16.0, fat: 13.0, carbs: 2.0, category: '肉类' },
  { key: 'chicken_wing', name: '鸡翅', portion: '2 只（约 150g，可食部100g）', grams: 100, calories: 194, protein: 17.4, fat: 14.1, carbs: 1.4, category: '肉类' },
  { key: 'chicken_fried', name: '炸鸡（带皮）', portion: '1 份（120g）', grams: 120, calories: 324, protein: 20.4, fat: 22.8, carbs: 12.0, category: '肉类' },
  { key: 'duck', name: '鸭肉', portion: '1 份（100g）', grams: 100, calories: 240, protein: 15.5, fat: 19.7, carbs: 0.3, category: '肉类' },
  { key: 'lamb', name: '羊肉', portion: '1 份（100g）', grams: 100, calories: 203, protein: 19.0, fat: 14.1, carbs: 0, category: '肉类' },
  { key: 'bacon', name: '培根', portion: '2 片（约 60g）', grams: 60, calories: 270, protein: 15.0, fat: 21.0, carbs: 3.6, category: '肉类' },
  { key: 'sausage', name: '火腿肠', portion: '1 根（约 50g）', grams: 50, calories: 106, protein: 6.0, fat: 7.0, carbs: 2.5, category: '肉类' },
  { key: 'cured_pork', name: '腊肉', portion: '1 份（50g）', grams: 50, calories: 249, protein: 5.8, fat: 24.4, carbs: 1.5, category: '肉类', hint: '腌制肉，钠和脂肪含量高，建议每次不超过 50g 并少放盐' },

  // ===== 家常菜 =====
  // 混合菜按「一盘约 300g」统一分量，数值为家常做法（含烹调用油约 15–25g）的估算值
  { key: 'mapo_tofu', name: '麻婆豆腐', portion: '1 份（300g）', grams: 300, calories: 460, protein: 23.0, fat: 36.0, carbs: 12.0, category: '家常菜', hint: '含豆瓣酱，钠偏高；豆腐 200g + 肉末 30g + 油约 20g 估算' },
  { key: 'kungpao_chicken', name: '宫保鸡丁', portion: '1 份（300g）', grams: 300, calories: 600, protein: 38.0, fat: 40.0, carbs: 24.0, category: '家常菜', hint: '花生与糖贡献较多热量，减重期建议少油少糖版' },
  { key: 'twice_cooked_pork', name: '回锅肉', portion: '1 份（300g）', grams: 300, calories: 750, protein: 22.0, fat: 68.0, carbs: 12.0, category: '家常菜', hint: '五花肉为主，脂肪占比高；可用瘦肉替代并撇去多余油脂' },
  { key: 'salt_fried_pork', name: '盐煎肉', portion: '1 份（300g）', grams: 300, calories: 550, protein: 20.0, fat: 46.0, carbs: 9.0, category: '家常菜' },
  { key: 'pepper_pork_shreds', name: '青椒肉丝', portion: '1 份（300g）', grams: 300, calories: 310, protein: 22.0, fat: 21.0, carbs: 10.0, category: '家常菜' },
  { key: 'garlic_sprout_pork', name: '蒜苔肉丝', portion: '1 份（300g）', grams: 300, calories: 370, protein: 21.0, fat: 20.0, carbs: 32.0, category: '家常菜' },
  { key: 'cauliflower_pork', name: '花菜肉片', portion: '1 份（300g）', grams: 300, calories: 290, protein: 19.0, fat: 19.0, carbs: 13.0, category: '家常菜' },
  { key: 'sweet_sour_cabbage', name: '糖醋莲白', portion: '1 份（300g）', grams: 300, calories: 230, protein: 3.0, fat: 15.0, carbs: 20.0, category: '家常菜', hint: '糖醋汁含糖，控糖人群建议减糖' },
  { key: 'tomato_egg_stir', name: '西红柿炒鸡蛋', portion: '1 份（300g）', grams: 300, calories: 370, protein: 15.0, fat: 29.0, carbs: 14.0, category: '家常菜', hint: '约用 2 个鸡蛋 + 1 个西红柿 + 20g 油' },
  { key: 'eggplant_pork', name: '茄子炒肉', portion: '1 份（300g）', grams: 300, calories: 400, protein: 18.0, fat: 32.0, carbs: 16.0, category: '家常菜', hint: '茄子吸油明显，可先蒸后炒减少用油' },
  { key: 'carrot_beef', name: '胡萝卜牛肉', portion: '1 份（300g）', grams: 300, calories: 320, protein: 22.0, fat: 19.0, carbs: 16.0, category: '家常菜' },
  { key: 'celery_pork_shreds', name: '芹菜肉丝', portion: '1 份（300g）', grams: 300, calories: 280, protein: 18.0, fat: 19.0, carbs: 9.0, category: '家常菜' },
  { key: 'yellow_chive_pork', name: '韭黄肉丝', portion: '1 份（300g）', grams: 300, calories: 290, protein: 19.0, fat: 20.0, carbs: 9.0, category: '家常菜', hint: '韭黄易出水，大火快炒；热量主要来自肉丝与烹调用油' },
  { key: 'taro_pork_ribs', name: '芋儿烧排骨', portion: '1 份（300g）', grams: 300, calories: 550, protein: 21.0, fat: 37.0, carbs: 34.0, category: '家常菜', hint: '排骨按可食部约 100g 估算，脂肪偏高可先焯水去油；芋头淀粉多，可替代部分主食' },
  { key: 'shredded_potato', name: '土豆丝', portion: '1 份（300g）', grams: 300, calories: 330, protein: 6.0, fat: 15.0, carbs: 45.0, category: '家常菜', hint: '土豆淀粉含量高，接近主食而非蔬菜；醋溜少油版热量更低' },
  { key: 'cured_pork_garlic_sprout', name: '腊肉蒜苔', portion: '1 份（腊肉100g + 蒜苔200g，共300g）', grams: 300, calories: 620, protein: 16.0, fat: 49.0, carbs: 34.0, category: '家常菜', hint: '腊肉含盐高，炒时不必额外加盐；若额外放油每 5g 油加约 45 kcal' },

  // ===== 鱼虾 =====
  { key: 'carp', name: '鲤鱼', portion: '1 份（100g）', grams: 100, calories: 109, protein: 17.6, fat: 4.1, carbs: 0, category: '鱼虾' },
  { key: 'catfish', name: '鲫鱼', portion: '1 份（100g）', grams: 100, calories: 108, protein: 17.1, fat: 4.2, carbs: 0, category: '鱼虾' },
  { key: 'salmon', name: '三文鱼', portion: '1 份（100g）', grams: 100, calories: 139, protein: 17.2, fat: 7.8, carbs: 0, category: '鱼虾' },
  { key: 'shrimp', name: '基围虾', portion: '10 只（约 100g，可食部80g）', grams: 80, calories: 87, protein: 18.6, fat: 1.4, carbs: 0.8, category: '鱼虾' },
  { key: 'shrimp_large', name: '大闸蟹', portion: '1 只（约 150g，可食部75g）', grams: 75, calories: 103, protein: 17.5, fat: 2.6, carbs: 2.3, category: '鱼虾' },
  { key: 'crab', name: '梭子蟹', portion: '1 只（约 200g，可食部100g）', grams: 100, calories: 97, protein: 18.6, fat: 3.0, carbs: 1.0, category: '鱼虾' },
  { key: 'squid', name: '鱿鱼', portion: '1 份（100g）', grams: 100, calories: 89, protein: 17.0, fat: 1.4, carbs: 0, category: '鱼虾' },
  { key: 'clams', name: '花蛤', portion: '1 份（150g，可食部80g）', grams: 80, calories: 59, protein: 10.0, fat: 1.2, carbs: 1.8, category: '鱼虾' },

  // ===== 蛋奶 =====
  { key: 'egg', name: '鸡蛋', portion: '1 个（约 60g，可食部50g）', grams: 50, calories: 70, protein: 6.3, fat: 4.7, carbs: 0.5, category: '蛋奶' },
  { key: 'egg_white', name: '蛋白', portion: '1 个（约 33g）', grams: 33, calories: 15, protein: 3.5, fat: 0.1, carbs: 0.3, category: '蛋奶' },
  { key: 'egg_yolk', name: '蛋黄', portion: '1 个（约 17g）', grams: 17, calories: 55, protein: 2.8, fat: 4.9, carbs: 0.2, category: '蛋奶' },
  { key: 'salted_duck_egg', name: '咸鸭蛋', portion: '1 个（约 60g，可食部50g）', grams: 50, calories: 95, protein: 6.4, fat: 6.6, carbs: 0.6, category: '蛋奶' },
  { key: 'braised_egg', name: '卤鸡蛋', portion: '1 个（约 55g，可食部50g）', grams: 50, calories: 75, protein: 6.8, fat: 5.0, carbs: 0.8, category: '蛋奶' },
  { key: 'quail_egg', name: '鹌鹑蛋', portion: '5 个（约 60g，可食部50g）', grams: 50, calories: 80, protein: 6.4, fat: 5.6, carbs: 1.1, category: '蛋奶' },
  { key: 'century_egg', name: '皮蛋', portion: '1 个（约 60g，可食部50g）', grams: 50, calories: 85, protein: 6.2, fat: 5.4, carbs: 1.4, category: '蛋奶' },
  { key: 'milk', name: '牛奶', portion: '1 杯（250ml）', grams: 250, calories: 135, protein: 7.5, fat: 8.0, carbs: 12.5, category: '蛋奶' },
  { key: 'milk_skim', name: '脱脂牛奶', portion: '1 杯（250ml）', grams: 250, calories: 90, protein: 7.5, fat: 0.8, carbs: 12.5, category: '蛋奶' },
  { key: 'yogurt', name: '酸奶', portion: '1 杯（200g）', grams: 200, calories: 144, protein: 6.0, fat: 5.0, carbs: 20.0, category: '蛋奶' },
  { key: 'cheese', name: '奶酪片', portion: '1 片（约 25g）', grams: 25, calories: 100, protein: 6.2, fat: 7.6, carbs: 0.8, category: '蛋奶' },
  { key: 'tofu_pudding', name: '蒸蛋羹', portion: '1 碗（鸡蛋2个+水，约300g）', grams: 200, calories: 140, protein: 12.6, fat: 9.4, carbs: 1.0, category: '蛋奶' },

  // ===== 豆制品 =====
  { key: 'tofu', name: '豆腐', portion: '1 块（约 200g）', grams: 200, calories: 164, protein: 16.4, fat: 9.8, carbs: 5.0, category: '豆制品' },
  { key: 'tofu_dry', name: '豆腐干', portion: '3 片（约 100g）', grams: 100, calories: 140, protein: 14.0, fat: 7.5, carbs: 4.0, category: '豆制品' },
  { key: 'beancurd', name: '腐竹（干）', portion: '1 份（50g，泡发后150g）', grams: 50, calories: 225, protein: 16.0, fat: 10.0, carbs: 18.0, category: '豆制品' },
  { key: 'soy_milk', name: '豆浆', portion: '1 杯（250ml）', grams: 250, calories: 87, protein: 4.0, fat: 1.6, carbs: 14.0, category: '豆制品' },
  { key: 'yuba', name: '油豆腐', portion: '5 个（约 50g）', grams: 50, calories: 135, protein: 6.2, fat: 9.0, carbs: 6.0, category: '豆制品' },

  // ===== 蔬菜 =====
  { key: 'spinach', name: '菠菜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 46, protein: 5.6, fat: 1.0, carbs: 6.4, category: '蔬菜' },
  { key: 'cabbage', name: '白菜', portion: '1 份（250g，烹饪后）', grams: 250, calories: 43, protein: 2.5, fat: 0.5, carbs: 7.5, category: '蔬菜' },
  { key: 'bok_choy', name: '小白菜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 36, protein: 2.8, fat: 0.4, carbs: 5.8, category: '蔬菜' },
  { key: 'romaine', name: '生菜', portion: '1 份（150g，烹饪后）', grams: 150, calories: 18, protein: 1.4, fat: 0.15, carbs: 2.6, category: '蔬菜' },
  { key: 'broccoli', name: '西兰花', portion: '1 份（200g，烹饪后）', grams: 200, calories: 60, protein: 8.2, fat: 0.8, carbs: 9.2, category: '蔬菜' },
  { key: 'kale', name: '油麦菜', portion: '1 份（200g）', grams: 200, calories: 24, protein: 2.0, fat: 0.3, carbs: 3.0, category: '蔬菜' },
  { key: 'cauliflower', name: '花菜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 40, protein: 3.8, fat: 0.4, carbs: 5.0, category: '蔬菜' },
  { key: 'tomato', name: '西红柿', portion: '1 份（200g）', grams: 200, calories: 36, protein: 1.8, fat: 0.4, carbs: 6.4, category: '蔬菜' },
  { key: 'cucumber', name: '黄瓜', portion: '1 根（200g）', grams: 200, calories: 30, protein: 1.6, fat: 0.4, carbs: 4.0, category: '蔬菜' },
  { key: 'eggplant', name: '茄子', portion: '1 份（200g，烹饪后）', grams: 200, calories: 58, protein: 4.0, fat: 1.0, carbs: 10.0, category: '蔬菜' },
  { key: 'zucchini', name: '西葫芦', portion: '1 份（200g，烹饪后）', grams: 200, calories: 40, protein: 3.2, fat: 0.6, carbs: 5.0, category: '蔬菜' },
  { key: 'pepper', name: '青椒', portion: '1 份（200g，烹饪后）', grams: 200, calories: 36, protein: 2.2, fat: 0.6, carbs: 5.2, category: '蔬菜' },
  { key: 'carrot', name: '胡萝卜', portion: '1 份（150g，烹饪后）', grams: 150, calories: 55, protein: 1.5, fat: 0.3, carbs: 12.3, category: '蔬菜' },
  { key: 'radish', name: '白萝卜', portion: '1 份（200g）', grams: 200, calories: 30, protein: 1.6, fat: 0.3, carbs: 5.4, category: '蔬菜' },
  { key: 'onion', name: '洋葱', portion: '1 份（200g，烹饪后）', grams: 200, calories: 78, protein: 2.4, fat: 0.4, carbs: 17.0, category: '蔬菜' },
  { key: 'garlic', name: '大蒜', portion: '3 瓣（约 10g）', grams: 10, calories: 15, protein: 0.6, fat: 0.1, carbs: 3.4, category: '蔬菜' },
  { key: 'celery', name: '芹菜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 32, protein: 2.0, fat: 0.6, carbs: 4.0, category: '蔬菜' },
  { key: 'bean', name: '四季豆', portion: '1 份（200g，烹饪后）', grams: 200, calories: 54, protein: 4.2, fat: 0.8, carbs: 7.2, category: '蔬菜' },
  { key: 'edamame', name: '毛豆', portion: '1 份（150g，带壳）', grams: 150, calories: 108, protein: 10.0, fat: 5.0, carbs: 8.0, category: '蔬菜' },
  { key: 'snow_pea', name: '荷兰豆', portion: '1 份（200g，烹饪后）', grams: 200, calories: 56, protein: 4.0, fat: 0.6, carbs: 8.0, category: '蔬菜' },
  { key: 'luffa', name: '丝瓜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 38, protein: 2.4, fat: 0.4, carbs: 5.4, category: '蔬菜' },
  { key: 'bitter_gourd', name: '苦瓜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 40, protein: 2.8, fat: 0.4, carbs: 6.0, category: '蔬菜' },
  { key: 'pumpkin', name: '南瓜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 48, protein: 1.2, fat: 0.4, carbs: 11.2, category: '蔬菜' },
  { key: 'yam', name: '山药', portion: '1 份（150g，烹饪后）', grams: 150, calories: 102, protein: 2.7, fat: 0.3, carbs: 21.0, category: '蔬菜' },
  { key: 'round_cabbage', name: '莲花白', portion: '1 份（200g，烹饪后）', grams: 200, calories: 40, protein: 2.6, fat: 0.4, carbs: 7.0, category: '蔬菜' },
  { key: 'pickles', name: '泡菜', portion: '1 份（200g）', grams: 200, calories: 55, protein: 2.0, fat: 0.5, carbs: 8.5, category: '蔬菜' },
  { key: 'mustard_root', name: '大头菜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 60, protein: 2.8, fat: 0.5, carbs: 10.0, category: '蔬菜' },
  { key: 'baby_mustard', name: '儿菜', portion: '1 份（200g，烹饪后）', grams: 200, calories: 35, protein: 2.8, fat: 0.4, carbs: 5.0, category: '蔬菜' },
  { key: 'pea_shoot', name: '豌豆尖', portion: '1 份（200g，烹饪后）', grams: 200, calories: 55, protein: 4.4, fat: 0.8, carbs: 8.0, category: '蔬菜' },
  { key: 'garlic_sprout', name: '蒜苔', portion: '1 份（100g）', grams: 100, calories: 61, protein: 2.4, fat: 0.2, carbs: 15.4, category: '蔬菜' },

  // ===== 菌菇 =====
  { key: 'mushroom', name: '鲜香菇', portion: '1 份（200g）', grams: 200, calories: 54, protein: 5.0, fat: 0.6, carbs: 9.0, category: '菌菇' },
  { key: 'shiitake_dry', name: '干香菇', portion: '1 份（30g，泡发后150g）', grams: 30, calories: 87, protein: 10.2, fat: 1.2, carbs: 18.0, category: '菌菇' },
  { key: 'enoki', name: '金针菇', portion: '1 份（150g，烹饪后）', grams: 150, calories: 30, protein: 2.4, fat: 0.4, carbs: 5.4, category: '菌菇' },
  { key: 'oyster_mushroom', name: '平菇', portion: '1 份（200g）', grams: 200, calories: 50, protein: 4.0, fat: 0.6, carbs: 8.6, category: '菌菇' },

  // ===== 水果 =====
  { key: 'apple', name: '苹果', portion: '1 个（约 200g，可食部150g）', grams: 150, calories: 82, protein: 0.4, fat: 0.4, carbs: 21.5, category: '水果' },
  { key: 'banana', name: '香蕉', portion: '1 根（约 150g，可食部100g）', grams: 100, calories: 91, protein: 1.4, fat: 0.2, carbs: 22.0, category: '水果' },
  { key: 'orange', name: '橙子', portion: '1 个（约 200g，可食部130g）', grams: 130, calories: 59, protein: 1.0, fat: 0.3, carbs: 14.3, category: '水果' },
  { key: 'grape', name: '葡萄', portion: '1 串（约 200g，可食部150g）', grams: 150, calories: 65, protein: 0.9, fat: 0.3, carbs: 16.5, category: '水果' },
  { key: 'watermelon', name: '西瓜', portion: '1 片（约 300g，可食部200g）', grams: 200, calories: 62, protein: 0.8, fat: 0.2, carbs: 15.4, category: '水果' },
  { key: 'pear', name: '梨', portion: '1 个（约 200g，可食部150g）', grams: 150, calories: 78, protein: 0.5, fat: 0.6, carbs: 19.8, category: '水果' },
  { key: 'peach', name: '桃子', portion: '1 个（约 200g，可食部150g）', grams: 150, calories: 66, protein: 1.0, fat: 0.2, carbs: 16.0, category: '水果' },
  { key: 'kiwi', name: '猕猴桃', portion: '1 个（约 100g）', grams: 100, calories: 61, protein: 0.8, fat: 0.6, carbs: 14.5, category: '水果' },
  { key: 'strawberry', name: '草莓', portion: '1 份（150g）', grams: 150, calories: 48, protein: 1.5, fat: 0.5, carbs: 10.5, category: '水果' },
  { key: 'blueberry', name: '蓝莓', portion: '1 份（100g）', grams: 100, calories: 57, protein: 0.7, fat: 0.3, carbs: 14.5, category: '水果' },
  { key: 'pineapple', name: '菠萝', portion: '1 份（150g，可食部）', grams: 150, calories: 77, protein: 0.7, fat: 0.2, carbs: 20.5, category: '水果' },
  { key: 'mango', name: '芒果', portion: '1 个（约 300g，可食部180g）', grams: 180, calories: 102, protein: 0.8, fat: 0.5, carbs: 26.0, category: '水果' },
  { key: 'cherry', name: '樱桃', portion: '1 份（100g）', grams: 100, calories: 46, protein: 1.1, fat: 0.2, carbs: 10.2, category: '水果' },
  { key: 'pomelo', name: '柚子', portion: '2 瓣（约 200g 果肉）', grams: 200, calories: 82, protein: 1.6, fat: 0.4, carbs: 19.0, category: '水果' },
  { key: 'durian', name: '榴莲', portion: '1 块（约 150g 果肉）', grams: 150, calories: 220, protein: 3.9, fat: 5.0, carbs: 42.5, category: '水果' },
  { key: 'lemon', name: '柠檬', portion: '1 个（约 60g）', grams: 60, calories: 21, protein: 0.7, fat: 0.7, carbs: 3.7, category: '水果' },
  { key: 'persimmon', name: '柿子', portion: '1 个（约 200g，可食部150g）', grams: 150, calories: 111, protein: 0.6, fat: 0.2, carbs: 27.8, category: '水果' },
  { key: 'jujube', name: '大枣', portion: '5 颗（约 30g）', grams: 30, calories: 80, protein: 1.4, fat: 0.2, carbs: 19.0, category: '水果' },
  { key: 'longan', name: '桂圆', portion: '10 颗（约 100g，可食部50g）', grams: 50, calories: 36, protein: 0.6, fat: 0.1, carbs: 8.3, category: '水果' },

  // ===== 坚果 =====
  { key: 'peanut', name: '花生米', portion: '1 份（30g，约 50 粒）', grams: 30, calories: 170, protein: 7.7, fat: 13.0, carbs: 4.5, category: '坚果' },
  { key: 'walnut', name: '核桃', portion: '3 个（约 15g，可食部8g×3=24g）', grams: 24, calories: 156, protein: 5.2, fat: 14.4, carbs: 3.6, category: '坚果' },
  { key: 'almond', name: '杏仁', portion: '1 份（30g，约 20 颗）', grams: 30, calories: 170, protein: 6.2, fat: 15.0, carbs: 4.0, category: '坚果' },
  { key: 'cashew', name: '腰果', portion: '1 份（30g，约 20 颗）', grams: 30, calories: 170, protein: 5.1, fat: 13.2, carbs: 8.4, category: '坚果' },
  { key: 'sesame', name: '芝麻', portion: '1 勺（约 10g）', grams: 10, calories: 55, protein: 2.0, fat: 4.0, carbs: 1.9, category: '坚果' },

  // ===== 汤羹 =====
  { key: 'egg_tomato_soup', name: '番茄蛋汤', portion: '1 碗（300g）', grams: 300, calories: 105, protein: 7.8, fat: 5.6, carbs: 8.4, category: '汤羹' },
  { key: 'wonton_soup', name: '馄饨汤', portion: '1 碗（5 只，约 250g）', grams: 250, calories: 220, protein: 12.0, fat: 6.0, carbs: 30.0, category: '汤羹' },
  { key: 'spare_rib_soup', name: '排骨汤', portion: '1 碗（300g）', grams: 300, calories: 150, protein: 15.0, fat: 6.0, carbs: 6.0, category: '汤羹' },
  { key: 'corn_rib_soup', name: '玉米排骨汤', portion: '1 碗（300g）', grams: 300, calories: 165, protein: 14.5, fat: 6.0, carbs: 11.0, category: '汤羹' },
  { key: 'chicken_soup', name: '鸡汤', portion: '1 碗（300g）', grams: 300, calories: 120, protein: 15.0, fat: 5.4, carbs: 1.8, category: '汤羹' },
  { key: 'seaweed_soup', name: '紫菜蛋花汤', portion: '1 碗（300g）', grams: 300, calories: 90, protein: 5.0, fat: 3.2, carbs: 9.0, category: '汤羹' },
  { key: 'miso_soup', name: '味噌汤', portion: '1 碗（300g）', grams: 300, calories: 60, protein: 4.5, fat: 2.1, carbs: 5.4, category: '汤羹' },
  { key: 'hot_pot', name: '火锅涮料（平均）', portion: '1 份（各种肉菜豆腐，约 200g 可食）', grams: 200, calories: 280, protein: 20.0, fat: 12.0, carbs: 18.0, category: '汤羹', hint: '仅为粗略估算，实际取决于选料' },

  // ===== 饮品 =====
  { key: 'coffee_black', name: '美式咖啡', portion: '1 杯（250ml）', grams: 250, calories: 5, protein: 0.3, fat: 0.2, carbs: 0, category: '饮品' },
  { key: 'coffee_latte', name: '拿铁', portion: '1 杯（300ml）', grams: 300, calories: 195, protein: 10.0, fat: 10.0, carbs: 16.0, category: '饮品' },
  { key: 'coffee_mocha', name: '摩卡', portion: '1 杯（300ml）', grams: 300, calories: 350, protein: 10.0, fat: 16.0, carbs: 42.0, category: '饮品' },
  { key: 'tea_green', name: '绿茶', portion: '1 杯（300ml）', grams: 300, calories: 0, protein: 0, fat: 0, carbs: 0, category: '饮品' },
  { key: 'tea_black', name: '红茶', portion: '1 杯（300ml）', grams: 300, calories: 0, protein: 0, fat: 0, carbs: 0, category: '饮品' },
  { key: 'tea_puer', name: '普洱茶', portion: '1 杯（300ml）', grams: 300, calories: 0, protein: 0, fat: 0, carbs: 0, category: '饮品' },
  { key: 'tea_milk', name: '奶茶', portion: '1 杯（500ml，全糖）', grams: 500, calories: 350, protein: 5.0, fat: 10.0, carbs: 60.0, category: '饮品' },
  { key: 'cola', name: '可乐', portion: '1 罐（330ml）', grams: 330, calories: 147, protein: 0, fat: 0, carbs: 35.0, category: '饮品' },
  { key: 'juice_orange', name: '橙汁', portion: '1 杯（250ml，100%）', grams: 250, calories: 110, protein: 1.5, fat: 0.2, carbs: 25.0, category: '饮品' },
  { key: 'beer', name: '啤酒', portion: '1 罐（330ml）', grams: 330, calories: 143, protein: 1.5, fat: 0, carbs: 10.0, category: '饮品' },
  { key: 'red_wine', name: '红酒', portion: '1 小杯（100ml）', grams: 100, calories: 85, protein: 0.2, fat: 0, carbs: 2.6, category: '饮品' },
  { key: 'baijiu_53', name: '高度白酒（53度）', portion: '1 小杯（50ml）', grams: 50, calories: 148, protein: 0, fat: 0, carbs: 0, category: '饮品' },
  { key: 'baijiu_38', name: '低度白酒（38度）', portion: '1 小杯（50ml）', grams: 50, calories: 106, protein: 0, fat: 0, carbs: 0, category: '饮品' },

  // ===== 零食 =====
  { key: 'chocolate', name: '黑巧克力（70%）', portion: '30g（约 3 小块）', grams: 30, calories: 180, protein: 3.0, fat: 15.0, carbs: 11.0, category: '零食' },
  { key: 'chocolate_milk', name: '牛奶巧克力', portion: '30g（约 3 小块）', grams: 30, calories: 170, protein: 2.4, fat: 10.8, carbs: 16.2, category: '零食' },
  { key: 'potato_chips', name: '薯片', portion: '1 小袋（约 100g）', grams: 100, calories: 550, protein: 6.0, fat: 35.0, carbs: 45.0, category: '零食' },
  { key: 'cookies', name: '曲奇饼干', portion: '3 块（约 30g）', grams: 30, calories: 150, protein: 1.5, fat: 7.5, carbs: 18.0, category: '零食' },
  { key: 'cake_sponge', name: '海绵蛋糕', portion: '1 块（约 60g）', grams: 60, calories: 240, protein: 4.2, fat: 10.8, carbs: 33.0, category: '零食' },
  { key: 'ice_cream', name: '冰淇淋', portion: '1 球（约 100g）', grams: 100, calories: 220, protein: 4.0, fat: 10.0, carbs: 28.0, category: '零食' },
  { key: 'candy', name: '水果糖', portion: '1 份（50g，约 10 颗）', grams: 50, calories: 190, protein: 0, fat: 0, carbs: 48.0, category: '零食' },
  { key: 'popcorn', name: '爆米花', portion: '1 份（约 100g，空气炸）', grams: 100, calories: 387, protein: 11.0, fat: 4.3, carbs: 77.0, category: '零食' },

  // ===== 调料（常见高卡调料，便于用户单独记录用油/糖） =====
  { key: 'cooking_oil', name: '烹调油', portion: '1 汤匙（约 10g）', grams: 10, calories: 90, protein: 0, fat: 10.0, carbs: 0, category: '调料', hint: '炒菜加油，中餐用油较多时建议估算' },
  { key: 'soy_sauce', name: '酱油', portion: '1 汤匙（约 15g）', grams: 15, calories: 10, protein: 1.5, fat: 0, carbs: 1.5, category: '调料' },
  { key: 'sugar', name: '白糖', portion: '1 茶匙（约 5g）', grams: 5, calories: 19, protein: 0, fat: 0, carbs: 5.0, category: '调料' },
  { key: 'honey', name: '蜂蜜', portion: '1 汤匙（约 15g）', grams: 15, calories: 48, protein: 0.3, fat: 0, carbs: 14.4, category: '调料' },
  { key: 'mayo', name: '沙拉酱/蛋黄酱', portion: '1 汤匙（约 15g）', grams: 15, calories: 90, protein: 0.2, fat: 10.0, carbs: 1.2, category: '调料' },
];

export function foodByKey(key: string): FoodItem | undefined {
  return FOODS.find((f) => f.key === key);
}

export function foodsByCategory(): Record<FoodCategory, FoodItem[]> {
  const out = {} as Record<FoodCategory, FoodItem[]>;
  for (const f of FOODS) {
    (out[f.category] ??= []).push(f);
  }
  return out;
}

export const CATEGORY_ORDER: FoodCategory[] = [
  '主食', '面食', '肉类', '家常菜', '鱼虾', '蛋奶', '豆制品', '蔬菜', '菌菇', '水果', '坚果', '汤羹', '饮品', '零食', '调料',
];

/** 每个分类的 emoji，用于分类标签与食物兜底图标 */
export const CATEGORY_EMOJI: Record<FoodCategory, string> = {
  主食: '🍚',
  面食: '🍜',
  肉类: '🍖',
  家常菜: '🥘',
  鱼虾: '🐟',
  蛋奶: '🥚',
  豆制品: '🫘',
  蔬菜: '🥬',
  菌菇: '🍄',
  水果: '🍎',
  坚果: '🥜',
  汤羹: '🍲',
  饮品: '🥤',
  零食: '🍪',
  调料: '🧂',
};

/** 每种食物的 emoji 兜底图标（真实照片加载失败/离线时显示） */
export const FOOD_EMOJI: Record<string, string> = {
  // 主食
  rice_bowl: '🍚',
  rice_small: '🍚',
  brown_rice: '🍚',
  sweet_potato: '🍠',
  potato_boiled: '🥔',
  taro: '🍠',
  corn_ear: '🌽',
  oatmeal: '🥣',
  millet_porridge: '🥣',
  veg_rice_porridge: '🥣',
  // 面食
  mantou: '🍞',
  baozi_meat: '🥟',
  baozi_veg: '🥟',
  steamed_bread: '🥐',
  noodles_soup: '🍜',
  noodles_fried: '🍜',
  dumpling_pork: '🥟',
  dumpling_veg: '🥟',
  bread_slice: '🍞',
  bread_white: '🍞',
  beef_guokui: '🫓',
  pork_guokui: '🫓',
  scallion_pancake: '🫓',
  // 肉类
  pork_lean: '🥩',
  pork_streak: '🥓',
  pork_chop: '🍖',
  beef_lean: '🥩',
  beef_stew: '🍲',
  chicken_breast: '🍗',
  chicken_leg: '🍗',
  chicken_wing: '🍗',
  chicken_fried: '🍗',
  duck: '🦆',
  lamb: '🥩',
  bacon: '🥓',
  sausage: '🌭',
  cured_pork: '🍖',
  // 家常菜
  mapo_tofu: '🥘',
  kungpao_chicken: '🍗',
  twice_cooked_pork: '🥘',
  salt_fried_pork: '🥩',
  pepper_pork_shreds: '🫑',
  garlic_sprout_pork: '🌿',
  cauliflower_pork: '🥦',
  sweet_sour_cabbage: '🥬',
  tomato_egg_stir: '🍅',
  eggplant_pork: '🍆',
  carrot_beef: '🥕',
  celery_pork_shreds: '🥬',
  yellow_chive_pork: '🌿',
  taro_pork_ribs: '🍖',
  shredded_potato: '🥔',
  cured_pork_garlic_sprout: '🥘',
  // 鱼虾
  carp: '🐟',
  catfish: '🐟',
  salmon: '🍣',
  shrimp: '🦐',
  shrimp_large: '🦀',
  crab: '🦀',
  squid: '🦑',
  clams: '🦪',
  // 蛋奶
  egg: '🥚',
  egg_white: '🥚',
  egg_yolk: '🍳',
  salted_duck_egg: '🥚',
  braised_egg: '🥚',
  quail_egg: '🥚',
  century_egg: '🥚',
  milk: '🥛',
  milk_skim: '🥛',
  yogurt: '🥛',
  cheese: '🧀',
  tofu_pudding: '🍳',
  // 豆制品
  tofu: '🫘',
  tofu_dry: '🫘',
  beancurd: '🫘',
  soy_milk: '🥛',
  yuba: '🫘',
  // 蔬菜
  spinach: '🥬',
  cabbage: '🥬',
  bok_choy: '🥬',
  romaine: '🥗',
  broccoli: '🥦',
  kale: '🥬',
  cauliflower: '🥦',
  tomato: '🍅',
  cucumber: '🥒',
  eggplant: '🍆',
  zucchini: '🥒',
  pepper: '🫑',
  carrot: '🥕',
  radish: '🥕',
  onion: '🧅',
  garlic: '🧄',
  celery: '🥬',
  bean: '🫛',
  edamame: '🫛',
  snow_pea: '🫛',
  luffa: '🥒',
  bitter_gourd: '🥒',
  pumpkin: '🎃',
  yam: '🍠',
  round_cabbage: '🥬',
  pickles: '🥬',
  mustard_root: '🥬',
  baby_mustard: '🥬',
  pea_shoot: '🌱',
  garlic_sprout: '🌿',
  // 菌菇
  mushroom: '🍄',
  shiitake_dry: '🍄',
  enoki: '🍄',
  oyster_mushroom: '🍄',
  // 水果
  apple: '🍎',
  banana: '🍌',
  orange: '🍊',
  grape: '🍇',
  watermelon: '🍉',
  pear: '🍐',
  peach: '🍑',
  kiwi: '🥝',
  strawberry: '🍓',
  blueberry: '🫐',
  pineapple: '🍍',
  mango: '🥭',
  cherry: '🍒',
  pomelo: '🍈',
  durian: '🥥',
  lemon: '🍋',
  persimmon: '🍊',
  jujube: '🌰',
  longan: '🫒',
  // 坚果
  peanut: '🥜',
  walnut: '🌰',
  almond: '🌰',
  cashew: '🌰',
  sesame: '🌰',
  // 汤羹
  egg_tomato_soup: '🍲',
  wonton_soup: '🥟',
  spare_rib_soup: '🍲',
  corn_rib_soup: '🍲',
  chicken_soup: '🍲',
  seaweed_soup: '🍲',
  miso_soup: '🍲',
  hot_pot: '🍲',
  // 饮品
  coffee_black: '☕',
  coffee_latte: '☕',
  coffee_mocha: '☕',
  tea_green: '🍵',
  tea_black: '🍵',
  tea_puer: '🍵',
  tea_milk: '🧋',
  cola: '🥤',
  juice_orange: '🧃',
  beer: '🍺',
  red_wine: '🍷',
  baijiu_53: '🥃',
  baijiu_38: '🥃',
  // 零食
  chocolate: '🍫',
  chocolate_milk: '🍫',
  potato_chips: '🥔',
  cookies: '🍪',
  cake_sponge: '🍰',
  ice_cream: '🍨',
  candy: '🍬',
  popcorn: '🍿',
  // 调料
  cooking_oil: '🍶',
  soy_sauce: '🍶',
  sugar: '🥄',
  honey: '🍯',
  mayo: '🥫',
};

/** 食物 emoji：优先按 key 精确匹配，缺失时回退到分类 emoji */
export function foodEmoji(food: FoodItem): string {
  return FOOD_EMOJI[food.key] ?? CATEGORY_EMOJI[food.category];
}

/**
 * 个别食物名直接搜图命中效果差（如「米饭」搜出米粒对比图、「花蛤」搜出植物图），
 * 用更精确的查询词覆盖。key 优先匹配去括号后的名字。
 */
const PHOTO_QUERY_OVERRIDE: Record<string, string> = {
  米饭: '一碗米饭',
  小半碗米饭: '白米饭',
  味噌汤: 'miso soup',
  花蛤: '蛤蜊',
  火锅涮料: '火锅',
};

/**
 * 照片查询词：优先取覆盖表，否则去掉括号补充说明与"/"备选名，
 * 如「黑巧克力（70%）」→「黑巧克力」、「沙拉酱/蛋黄酱」→「沙拉酱」。
 */
function foodPhotoQuery(name: string): string {
  const stripped = name
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .split('/')[0]
    .trim();
  return PHOTO_QUERY_OVERRIDE[stripped] ?? PHOTO_QUERY_OVERRIDE[name] ?? stripped;
}

/** 必应图片缩略图服务：按查询词返回一张小图，无匹配时返回 404（触发 img onError） */
export function foodPhotoUrl(name: string): string {
  return `https://th.bing.com/th?q=${encodeURIComponent(foodPhotoQuery(name))}&w=160&h=160`;
}

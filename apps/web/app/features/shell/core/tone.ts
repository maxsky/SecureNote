// 状态的色调：标签、进度条用什么颜色。两套界面各自换成自己组件库的写法
//（Naive UI 的 type / status；Vant 的 type，其中 error 叫 danger，info 叫 primary）。

export type Tone = 'default' | 'info' | 'success' | 'warning' | 'error';

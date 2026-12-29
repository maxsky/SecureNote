// Vant 的组件由 unplugin-vue-components 按需引入，模板里直接写 <van-button> 即可。
// 这一行只是把 Vant 自带的全局组件类型声明带进来，让模板里的 van-* 标签有类型检查，不产生任何运行时代码。
import type {} from 'vant';

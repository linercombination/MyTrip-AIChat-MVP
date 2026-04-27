# Zustand Selector 导致白屏问题排查记录

这是一份针对本项目中一次非常典型、也非常有学习价值的前端运行时错误排查记录。

这个错误的价值在于：

1. 它不是语法错误
2. 它不是构建错误
3. 它不是接口错误
4. 它会表现成“页面直接白屏”
5. 但真正原因来自状态管理和 React 订阅机制的细节

所以这个问题非常适合作为一次工程化排错案例保留下来。

---

## 1. 现象是什么

当项目启动以后，页面直接白屏。

特点：

1. `pnpm --filter @mytrip/web build` 仍然可以通过
2. 没有明显的编译时报错
3. 但是浏览器打开页面后无法正常渲染
4. 这个问题发生在把消息结构从普通数组改成 `Map + order` 并接入 `zustand` 之后

也就是说：

**代码能构建，不代表运行时一定没问题。**

---

## 2. 最初容易误判成什么问题

遇到白屏时，最容易怀疑的通常是：

1. `Web Worker` 导入有问题
2. `tokenizer` 包过大或运行失败
3. `Map` 无法被持久化
4. 某个组件 JSX 写错
5. 中文乱码导致字符串异常

这些方向都不是完全没可能，但这次真正的根因不在这些地方。

---

## 3. 这次问题的真正根因

根因是：

**在 `zustand` selector 中直接返回了一个“每次都会重新创建的新数组”。**

当时的写法类似这样：

```js
const messages = useAppStore(selectOrderedMessages);
```

而 `selectOrderedMessages` 的实现是：

```js
export function selectOrderedMessages(state) {
  return state.messageOrder
    .map((id) => state.messageMap.get(id))
    .filter(Boolean);
}
```

问题就在这里：

- `map(...).filter(...)` 每次执行都会返回一个全新的数组引用
- 即使底层状态没变，这个 selector 返回值的引用也变了

对 `zustand + React` 来说，这会导致订阅层不断认为“值变了”。

最终可能触发：

1. 反复重新订阅
2. 反复重新渲染
3. 运行时死循环
4. 页面白屏

这类问题经常不会在构建阶段暴露，因为：

- 语法是对的
- 类型也是对的
- 逻辑在“表面上”也像是合理的

但运行时行为是错的。

---

## 4. 为什么这个问题这么隐蔽

因为从直觉上看，这段代码很正常：

```js
const messages = useAppStore(selectOrderedMessages);
```

很多人会觉得：

“我只是把 `Map + order` 转成数组，这不是很自然吗？”

但问题在于：

React 订阅 store 时，不只关心“内容是不是一样”，它还会关心“这次返回的引用是不是同一个”。

如果你的 selector 每次都返回：

- 一个新数组
- 一个新对象

那它就可能被当成“每次都变了”。

这就是这类 bug 难发现的地方。

---

## 5. 为什么它会导致白屏

可以这样理解：

1. React 组件订阅 `zustand`
2. selector 被执行
3. selector 返回一个新数组
4. React / zustand 认为状态有变化
5. 组件重新渲染
6. 重新渲染时 selector 又返回一个新数组
7. 再次被认为变化
8. 进入不断重复的渲染或订阅更新

最终结果就是：

- 页面渲染异常
- 极端情况下直接白屏

所以这不是“数据内容错了”，而是“引用稳定性错了”。

---

## 6. 这次问题出现在什么代码位置

出问题的核心位置在：

[apps/web/src/hooks/useChatController.js](E:/openSourceProject/vlist/apps/web/src/hooks/useChatController.js)

以及：

[apps/web/src/store/useAppStore.js](E:/openSourceProject/vlist/apps/web/src/store/useAppStore.js)

特别是这一类用法要警惕：

```js
useAppStore((state) => state.list.map(...))
useAppStore((state) => ({ a: state.a, b: state.b }))
useAppStore((state) => someTransform(state))
```

只要 selector 内部每次都创建新对象 / 新数组，就要小心。

---

## 7. 正确修复方式是什么

正确修复不是“把 selector 改复杂”，而是：

**不要在 `zustand selector` 里直接返回新的数组或对象。**

这次的修复方式是：

1. 在 store 中只取原始状态：
   - `messageMap`
   - `messageOrder`
2. 在组件 / hook 内部用 `useMemo` 派生最终数组

修复后的核心思路：

```js
const messageMap = useAppStore((state) => state.messageMap);
const messageOrder = useAppStore((state) => state.messageOrder);

const messages = useMemo(
  () => messageOrder.map((id) => messageMap.get(id)).filter(Boolean),
  [messageMap, messageOrder],
);
```

这样做的好处是：

1. `zustand selector` 返回的是原始引用
2. React 订阅层更稳定
3. 真正的派生逻辑交给 `useMemo`
4. 更符合“store 存原始状态，组件派生展示数据”的思路

---

## 8. 为什么 `useMemo` 方案更合理

因为它把两个概念分开了：

### `zustand selector`

负责：

- 取原始状态

### `useMemo`

负责：

- 派生视图层真正需要的数据结构

这是一种更稳定的写法。

你可以把它理解成：

**store 负责存，hook 负责算。**

而不是让 selector 同时负责“取 + 算 + 组装”。

---

## 9. 这个错误对架构的启发是什么

这次问题非常值得记住，因为它说明了一个很重要的工程原则：

**状态管理层尽量返回稳定引用，派生数据尽量放在视图层或 hook 层做。**

也就是说：

### 不推荐

```js
const data = useStore((state) => state.list.map(...));
```

### 更推荐

```js
const list = useStore((state) => state.list);
const data = useMemo(() => list.map(...), [list]);
```

这不仅能避免白屏问题，也会让代码职责更清晰。

---

## 10. 以后怎么快速识别这类问题

以后如果再遇到：

- 页面白屏
- 构建没报错
- 最近刚改了状态结构
- 最近引入了 `Map`、`Set`、selector 派生逻辑

优先检查下面几个点：

1. selector 里有没有返回新数组
2. selector 里有没有返回新对象
3. selector 里有没有做 `map/filter/reduce`
4. selector 里有没有做复杂 transform
5. 是否应该把 transform 挪到 `useMemo`

这个排查思路很有用。

---

## 11. 这次问题的结论

这次白屏不是因为：

- API 出错
- worker 出错
- 构建失败
- markdown 出错

而是因为：

**`zustand` selector 每次返回了新的数组引用，导致运行时订阅 / 渲染行为失稳。**

最终修复原则是：

1. store selector 尽量返回原始状态
2. 派生数组 / 对象放到 `useMemo`
3. 避免在 selector 中写 `map/filter` 这种每次创建新引用的逻辑

---

## 12. 这类错误为什么很有价值

因为它训练的是一种很重要的能力：

你不能只会看“语法对不对”，还要能意识到：

- React 运行时是怎么订阅状态的
- 引用稳定性为什么重要
- 状态管理层和视图层该怎么分工

这已经不只是“会写代码”，而是开始进入真正的工程思维了。

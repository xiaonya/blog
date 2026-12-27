---
title: "Kustomize"
sidebar_position: 2
---

# Kustomize

> 环境：kubectl 内置 Kustomize v5.8.1
> 所有结论均来自本集群实测

## 核心认知

| 认知 | 一句话 |
|---|---|
| 它是 **YAML 补丁器**，不是模板引擎 | 没有变量、没有 if/for，源清单始终是合法 Kubernetes YAML |
| 渲染在**客户端**完成 | apiserver 收到的只是普通 YAML，不知道有 base/overlay |
| 一份 base → N 个环境 | 差异写进 overlay，不复制文件 |
| `-k` = 渲染 + apply | 等价于 `kubectl kustomize <dir> \| kubectl apply -f -` |
| 每个字段都有确定的**落点** | 写哪一行、改哪个字段，是可预测的 |

---

# 一、它解决什么问题

同一份应用要在 dev / staging / prod 部署，差异只有命名空间、副本数、镜像 tag、环境标签。常见四种做法：

| 做法 | 问题 |
|---|---|
| 复制多份 YAML（`dev.yaml` / `prod.yaml`） | 改一处要同步 N 份，迟早漂移；review 时看不出两份真正的差异 |
| `sed` / `envsubst` 脚本替换 | 替换规则隐式，不在文件里，不可审计；改错一个变量是静默的 |
| Helm 模板 | 源文件被改成 Go template，**不再是合法的 Kubernetes 清单**，`kubectl apply -f` 都跑不了；变量侵入每一行 |
| **Kustomize** | 源清单保持合法，差异集中在 overlay，渲染结果是纯 YAML，可 diff、可 review |

一句话概括 Kustomize 的定位：**在不污染源清单的前提下，叠加环境差异。**

它和 Helm 的分界也在这里——Helm 是"改造源文件"，Kustomize 是"源文件不动，外面加补丁"。

## 1.1 能做到什么效果

| 能力 | 效果 |
|---|---|
| 多环境复用一份 base | 改 base 一处，所有环境同步 |
| 不改源文件改镜像 | `images:` 一行替换 repository/tag，不动 Deployment |
| 环境差异可代码化 | 差异全部写在 overlay 的 `kustomization.yaml` 里，进 Git、可 review |
| 渲染结果可与集群比对 | `kubectl diff -k` 告诉你 apply 后会改哪几行 |
| 与 GitOps 天然配合 | ArgoCD / Flux 都直接调用 kustomize build |

---

# 二、kustomization.yaml 每一行产生什么影响

这是本节的核心：**每个字段改的是哪个具体位置**。

## 2.1 结构

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kz-dev
namePrefix: dev-
resources:
- ../../base
labels:
- pairs:
    env: dev
  includeSelectors: true
patches:
- path: web-patch.yaml
```

| 字段 | 作用位置 | 说明 |
|---|---|---|
| `resources` | 输入清单 | 引用文件、目录或其他 kustomization。只决定"拿什么来做输入"，本身不产生修改 |
| `namespace` | 每个对象的 `metadata.namespace` | **不创建 Namespace 对象**，只改字段；ns 不存在则 apply 报错 |
| `namePrefix` | 每个对象的 `metadata.name` | 同时**同步更新所有引用**（Service 名、ConfigMap/Secret 挂载名、envFrom 引用等） |
| `labels.pairs` | `metadata.labels` | 必加，共 2 处（每个对象一处） |
| `labels.includeSelectors` | + 3 处 | 见下表 |
| `labels.includeTemplates` | + 1 处 | 只写 Pod 模板，不动选择关系 |
| `patches[].path` | — | 引用补丁文件 |
| `patches[].target` | — | 指定补丁打给谁，**JSON6902 必需** |
| `patches[].patch` | — | 内联的补丁内容 |

## 2.2 标签落点：三档实测

同样的 `env: dev`，开关不同，落点数量不同：

| 写法 | 落点 | 处数 |
|---|---|---|
| 只 `pairs` | Service `metadata.labels`、Deployment `metadata.labels` | **2** |
| `+ includeTemplates: true` | 上述 2 处 + `Deployment.spec.template.metadata.labels` | **3** |
| `+ includeSelectors: true` | 上述 3 处 + `Service.spec.selector` + `Deployment.spec.selector.matchLabels` | **5** |

包含关系：`includeSelectors` ⊃ `includeTemplates` ⊃ 仅 `metadata.labels`。

`includeSelectors: true` 会**自动连带**写 Pod 模板，因为 Deployment 的 `matchLabels` 必须与模板 labels 匹配，否则对象非法——kustomize 不能只改 selector 不改模板。

## 2.3 为什么默认是 false

| 变更位置 | 后果 |
|---|---|
| Service `spec.selector` | 立即改变流量走向，可能清空后端或接入错误 Pod，**不报错** |
| Deployment `spec.selector` | `apps/v1` 中不可变，apply 报 `field is immutable`，只能删了重建 |

**`includeSelectors` 是给「从零创建的环境」用的，不是给「改造存量环境」用的。**

## 2.4 另外两个不写 patch 的字段

```yaml
images:
- name: nginx
  newName: registry.example.com/nginx
  newTag: "1.27"

replicas:
- name: web        # 用 base 原名，不是 dev-web
  count: 3
```

`images` 替换容器的 `image` 字段，不需要写 patch，也不用改源文件。`replicas` 直接改 `spec.replicas`，`name` 匹配的是 **base 中的原始名**（实测写 `web` 或 `dev-web` 当前版本都生效，但写原名更稳，base 改名时不用跟着改）。

---

# 三、补丁的两种机制（Day2 内容）

`patches` 的补丁内容有两种写法，对应 Kubernetes 的两种 PATCH 类型：

| | **Strategic Merge Patch** | **JSON6902 Patch** |
|---|---|---|
| 输入形状 | 一段**不完整的 YAML**，形状与目标对象一致 | 一组**操作指令** `{op, path, value}` |
| 表达方式 | 「我要的对象长这样」 | 「先做 A，再做 B」 |
| 需要 `target` 吗 | **不需要**，补丁自带 `apiVersion`/`kind`/`metadata.name` | **需要**，op 数组没有身份信息 |
| 列表处理 | 按 merge key（`name`）匹配，只改命中项 | 按数组下标 `containers/0` 定位 |
| 删除字段 | 写 `null` | `op: remove` |
| 删除列表项 | `$patch: delete` | `op: remove` + 下标 |
| 脆弱性 | 低，与列表顺序无关 | 高，下标一变就错位 |

## 3.1 一份实测结果

同一个目标（改镜像 + 加 sidecar），两种写法渲染出来**只差对象名**：

```diff
-  name: smp-web
+  name: json-web
```

容器段逐字一致：

```yaml
containers:
- image: nginx:1.27-alpine
  name: nginx
  ports:
  - containerPort: 80      # ← SMP 没写它，所以保留
- image: busybox:1.36
  name: logger             # ← 追加在第二位
```

`ports` 能保留的原因：SMP 按 merge key `name: nginx` 命中后，**只覆盖显式写出的字段，未提到的原样保留**。JSON6902 的 `op: replace` 精确指向一个叶子节点，其他位置天然不受影响。

## 3.2 补丁放在哪是自由选择

| 补丁形式 | 内联 | 外置文件 |
|---|---|---|
| SMP | `patches: - patch: \|-` + 对象片段 | `patches: - path: web-patch.yaml` |
| JSON6902 | `patches: - target: ... patch: \|-` + op 数组 | `patches: - target: ... path: web-ops.yaml` |

位置不影响语义。SMP 内容长放独立文件，JSON6902 只有两三条 op 内联更紧凑。

---

# 四、一个完整的实例

## 4.1 结构

```
kustomize-lab/
├── base/
│   ├── kustomization.yaml   resources: [deployment.yaml, service.yaml]
│   ├── deployment.yaml      name: web, replicas: 1, selector app=web
│   └── service.yaml         name: web, selector app=web, port 80
└── overlays/
    ├── dev/          namespace kz-dev,  prefix dev-, env=dev, selectors=true
    └── shared-prod/  namespace kz-shared, prefix prd-, env=prod, selectors=false
```

`base` 渲染后与源文件内容一致（只有键序被规范化），证明 base 层不做任何变换。这是判断"某一层有没有做变换"的依据：**产物与源不一致，说明有未声明的变换介入。**

## 4.2 渲染结果对照

| 配置 | 对象名 | namespace | Service 的 `spec.selector` | Pod 模板 labels |
|---|---|---|---|---|
| base | `web` | （default） | `app: web` | `app: web` |
| dev | `dev-web` | `kz-dev` | `app: web, env: dev` | `app: web, env: dev` |
| shared-prod | `prd-web` | `kz-shared` | `app: web` | `app: web` |

`shared-prod` 的 Deployment `metadata.labels` 里有 `env: prod`，但 **Pod 模板上没有**——这是 `includeSelectors: false` 的直接后果。

---

# 五、环境隔离实测

同一命名空间放两套，只差一个变量，验证标签到底能隔离什么。

| overlay | namespace | namePrefix | labels |
|---|---|---|---|
| `shared-dev` | `kz-shared` | `dev-` | `env: dev` + `includeSelectors: true` |
| `shared-prod` | `kz-shared` | `prd-` | `env: prod` + `includeSelectors: false` |

```bash
kubectl -n kz-shared get endpoints dev-web prd-web
```

```
NAME      ENDPOINTS
dev-web   10.244.85.194:80
prd-web   10.244.85.194:80,10.244.85.222:80
```

| Service | selector | 命中 Pod 数 |
|---|---|---|
| `dev-web` | `app=web, env=dev` | 1（只自己） |
| `prd-web` | `app=web` | **2（两套都被选中）** |

把 dev 的首页改成 `I AM DEV`，从 prod 的 Pod 里连打 6 次 `prd-web`，结果是「默认页 / I AM DEV」交替出现——**生产流量被均匀分到了开发环境**。

三条结论：

1. `namePrefix` 只改对象名，**不进 selector**，无法隔离
2. 只有 `app: web` 时，同 ns 内全局匹配，不分环境
3. `includeSelectors: true` 的唯一价值：**共享命名空间时，环境标识必须同时进 selector 和 Pod 标签**

---

# 六、命令速查

```bash
kubectl kustomize <dir>     # 只渲染，不落地（排错第一步）
kubectl apply -k <dir>      # 渲染并应用
kubectl diff -k <dir>       # 渲染后与集群现状比对，不落地
kubectl delete -k <dir>     # 按渲染结果删除
```

`-f` 与 `-k` 的区别只有一点：`-f` 传目录只做文件遍历、原样提交；`-k` 必须先渲染。带 `kustomization.yaml` 的目录只能用 `-k`。

---

# 七、坑

| 坑 | 现象 | 原因 |
|---|---|---|
| `namespace:` 以为会建 ns | `namespaces "kz-dev" not found` | 只改对象字段，不生成 Namespace 对象 |
| 空目录 `apply -k` | `unable to find one of 'kustomization.yaml'` | 缺入口文件 |
| 对存量 Deployment 启用 `includeSelectors` | `field is immutable` | selector 变了，而它不可变 |
| patch 里写 `namePrefix` 后的名字 | `no matches for Id` | patch 匹配的是 base 原名 |
| SMP 缩进层级对不上 | **静默忽略**，不报错 | 结构不匹配时匹配不到目标，无告警 |
| JSON6902 下标写错 | 改到别的容器且不报错 | 位置寻址，不校验身份 |

---

# 八、考纲定位

`CKA_Curriculum_v1.35.pdf` 中与 Kustomize 相关的只有一句（Cluster Architecture，25% 域）：

> **Use Helm and Kustomize to install cluster components**

要求动词是 **Use**，不是「设计 patch 策略」。考试形态通常是给一个目录用 `apply -k` 部署，评分看组件是否运行。

| 内容 | 考试需要程度 |
|---|---|
| `kubectl apply -k` / `kubectl kustomize` / `diff -k` | 必会 |
| 读懂 `resources` / `namespace` / `namePrefix` / `labels` | 必会 |
| 读懂 `patches` 两种写法 | 能看懂即可 |
| `includeSelectors` 落点、merge key 机制、双环境隔离 | **超纲**，理解即可 |

patch 不生效时的排查顺序：先 `kubectl kustomize` 看渲染结果里目标字段变了没有，再判断是 patch 没匹配上，还是被后续变换覆盖。

---

# 九、速记卡片

```
Kustomize = 源清单不动，外面加补丁    渲染在客户端，apiserver 只看结果
-k = 渲染 + apply                     kustomize <dir> = 只看不落地
namespace 只改字段，不建 ns            namePrefix 改名字 + 同步引用，不进 selector
labels: 2 处 → includeTemplates 3 处 → includeSelectors 5 处
SMP 写形状（自定位）                  JSON6902 写步骤（必须 target）
删字段 null / remove                  删列表项 $patch: delete / remove
patch 里的 name 用 base 原名
```

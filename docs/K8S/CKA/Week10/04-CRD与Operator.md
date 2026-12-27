---
title: "CRD 与 Operator"
sidebar_position: 4
---

# CRD 与 Operator

> 环境：集群 v1.36.7，cert-manager v1.22.0
> 所有结论均来自本集群实测

## 核心认知

| 认知 | 一句话 |
|---|---|
| **CRD 是类型定义** | 告诉 apiserver「存在 WebApp 这个类型，它长这样」 |
| **CR 是实例** | 一份具体配置，存在 etcd 里 |
| **Operator 是行为** | 跑在集群里的控制器，监听 CR 并把它变成真实资源 |
| **CRD 不产生行为** | 建了 CRD 和 CR，集群里什么工作负载都不会出现 |
| 校验分两种 | 超范围**拒绝**，未知字段**剪枝**（成功但没存） |
| `spec` 与 `status` 分离 | 主资源接口改不动 `status`，只有 `--subresource=status` 能写 |

---

# 一、CRD：注册一个新类型

## 1.1 三层关系

| 层 | 是什么 | 谁写 |
|---|---|---|
| **CRD** | 类型定义（`CustomResourceDefinition`） | 你手写 |
| **CR** | 该类型的实例（`kind: WebApp`） | 你手写 |
| **Operator** | 控制器，监听 CR 并 reconcile | 厂商/社区 |

你早就在用 CRD 了——集群里 40 多个：Calico 的 `IPPool`、Gateway API 的 `Gateway`/`HTTPRoute`、cert-manager 的 `Certificate`，全都是。`kubectl get gateway` 能列出对象，是因为 CRD 已注册；Gateway 真能转发流量，是因为 NGF 的 controller 在监听。

## 1.2 CRD 的 YAML 解剖

```yaml
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: webapps.demo.example.com      # 铁律：<复数>.<组>
spec:
  group: demo.example.com
  scope: Namespaced                   # 或 Cluster
  names:
    plural: webapps                   # kubectl get webapps
    singular: webapp
    kind: WebApp                      # YAML 里的 kind
    shortNames: [wa]                  # kubectl get wa
  versions:
  - name: v1
    served: true                      # 通过这个版本提供 API
    storage: true                     # 持久化版本，只能有一个 true
    schema:
      openAPIV3Schema: ...            # 字段定义 + 校验规则
    additionalPrinterColumns: ...     # kubectl get 显示的列
    subresources:
      status: {}                      # 启用 status 子资源
```

| 字段 | 作用 | 要点 |
|---|---|---|
| `metadata.name` | 资源全名 | **必须是 `<plural>.<group>`**，写错就报 `NamesAccepted False` |
| `spec.group` | API 组 | CR 的 `apiVersion` = `<group>/<version>` |
| `spec.scope` | `Namespaced` / `Cluster` | 决定 CR 要不要写 namespace |
| `versions[].storage` | 持久化版本 | 多个版本时只能一个 `true` |
| `openAPIV3Schema` | 结构 + 校验 | 决定什么字段合法、什么值合法 |
| `additionalPrinterColumns` | `get` 的列 | 只是展示，不影响存储 |

## 1.3 注册后 apiserver 的变化

**没有改代码，没有重启 apiserver**，只是 apply 了一个 CRD：

```bash
kubectl api-resources | grep -i webapp
# webapps   wa   demo.example.com/v1   true   WebApp

kubectl explain webapp.spec
# 能列出 image / replicas 及 required 标记

kubectl get wa
```

这是 Kubernetes 能长出新 API 的机制——Gateway API、Calico、cert-manager 都是这么进来的。

## 1.4 建一个 CR，然后观察「什么都没发生」

```bash
kubectl -n kz-crd get wa
# NAME     IMAGE          REPLICAS
# my-app   nginx:alpine   2

kubectl -n kz-crd get all
# No resources found in kz-crd namespace.
```

`get wa` 显示了 `IMAGE` 和 `REPLICAS` 两列——这是 `additionalPrinterColumns` 生效；`get all` 是空的——**`spec.replicas: 2` 躺在 etcd 里，没有任何人读它**。

`get all` 不会列出 CR，因为 `all` 这个类别不包含自定义资源。

---

# 二、schema 校验的三种结果

`openAPIV3Schema` 在**写入时**做校验，但不同错误的表现完全不同：

| 情况 | 返回 | 字段是否落库 |
|---|---|---|
| 类型/范围/必填不满足 | **error**，422 | 否，请求被拒 |
| 未知字段 | **warning** + 成功（`no change`） | 否，被剪枝 |
| 正常字段 | 成功 | 是 |

## 2.1 实测

**超范围**（`maximum: 10`，传 99）：

```
The WebApp "my-app" is invalid: spec.replicas: Invalid value: 99:
spec.replicas in body should be less than or equal to 10
```

**缺必填**（`required: [image]`，不写 image）：

```
The WebApp "bad-app" is invalid: spec.image: Required value
```

**未知字段**（传 `color: "red"`，schema 里没有）：

```
Warning: unknown field "spec.color"
webapp.demo.example.com/my-app patched (no change)
```

随后 `get -o yaml` 里**找不到 color**，`resourceVersion` 也没变。

## 2.2 要修正的误区：不是完全静默

那行 `Warning` 来自 apiserver 的 **server-side field validation**（kubectl 1.25+ 默认 `--validate=warn`）。服务端知道你不认识的字段，会提示，但仍然接受请求并剪枝。

- 加 `--validate=ignore` 就真的没有任何提示
- CI 或脚本里如果没处理 warning 输出，这类错误会被完全吞掉

`(no change)` 的含义：剪枝之后 patch 变成空操作，对象没变，apiserver 不写入新版本。

---

# 三、status 子资源：spec 与 status 隔离

## 3.1 加两处

**第一处** `versions[0]` 下（和 `schema` 平级）：

```yaml
    subresources:
      status: {}
```

**第二处** `properties` 下（和 `spec` 平级，**漏了 status 会被剪枝**）：

```yaml
          status:
            type: object
            properties:
              phase:
                type: string
              readyReplicas:
                type: integer
```

## 3.2 实测

```bash
# 子资源接口写 status
kubectl -n kz-crd patch wa my-app --subresource=status --type=merge \
  -p '{"status":{"phase":"Running","readyReplicas":2}}'
# webapp.demo.example.com/my-app patched
# status:
#   phase: Running
#   readyReplicas: 2

# 主资源接口改 status
kubectl -n kz-crd patch wa my-app --type=merge -p '{"status":{"phase":"Hacked"}}'
# webapp.demo.example.com/my-app patched (no change)
# phase 仍然是 Running
```

启用 status 子资源后，**主资源的更新请求会忽略 status 字段**，只有 `--subresource=status` 的请求能改它。

## 3.3 为什么需要

| | 写 `spec` | 写 `status` |
|---|---|---|
| 谁写 | 用户 / GitOps | 控制器（Operator） |
| 接口 | 主资源 | `/status` 子资源 |
| 冲突 | 改 spec 不会冲掉控制器写的 status | 写 status 不会覆盖用户改的 spec |

没有这个隔离，用户改 `spec.replicas` 时带上一份旧的 `status`，就会把控制器刚写的观测结果冲掉；控制器频繁回写 status 也会和用户的 spec 更新互相覆盖。

---

# 四、Operator：让 CR 长出行为

## 4.1 Operator = CRD + Controller

CRD 提供类型，Controller 提供行为。Controller 的工作模式叫 **reconcile（调谐）**：

| 环节 | 做什么 |
|---|---|
| 监听 | watch 它负责的 CR，以及它创建的下游资源 |
| 对比 | 读 `spec`（期望）和集群现状（实际） |
| 执行 | 增删改下游资源（Deployment/Service/Secret…） |
| 回写 | 把观测结果写进 `status` |
| 循环 | 无论成败都再来一轮，失败就重试 |

关键特性是**水平触发（level-triggered）**：不是「收到事件做一次」，而是每次全量对比当前状态。所以删掉它创建的资源，它会重建。

**Operator ≠ Helm**：Helm 是安装时渲染一次 YAML；Operator 是跑在集群里的 Pod，持续监听。

## 4.2 cert-manager 实测

### 安装

```bash
helm repo add jetstack https://charts.jetstack.io
helm repo update
helm show values jetstack/cert-manager | grep -n -B2 -A4 'crds:'
helm install cert-manager jetstack/cert-manager \
  -n cert-manager --create-namespace \
  --set crds.enabled=true
```

`crds.enabled` 决定是否装 cert-manager 的 CRD（新版 chart 默认不装）。实测 chart `cert-manager-v1.22.0`。

### 三个组件

| Pod | 职责 |
|---|---|
| `cert-manager` | controller，真正做 reconcile |
| `cert-manager-cainjector` | 把 CA 注入 webhook 配置 |
| `cert-manager-webhook` | 校验 + 补默认值 |

装了 6 个 CRD：`certificates`、`certificaterequests`、`issuers`、`clusterissuers`、`orders.acme`、`challenges.acme`。

### 建 Issuer + Certificate

```yaml
apiVersion: cert-manager.io/v1
kind: Issuer
metadata:
  name: selfsigned
  namespace: kz-crd
spec:
  selfSigned: {}
---
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: demo-tls
  namespace: kz-crd
spec:
  secretName: demo-tls
  dnsNames:
  - demo.example.com
  issuerRef:
    name: selfsigned
    kind: Issuer
```

`Issuer`（命名空间级签发者） + `Certificate`（「请签一张，放到 demo-tls 这个 Secret」）。

**全程没有任何创建 Secret 的 YAML**，但 Secret 自己出现了。

### reconcile 的产物

```bash
kubectl -n kz-crd get issuer,certificate
# issuer/selfsigned               READY True
# certificate/demo-tls            READY True   SECRET demo-tls

kubectl -n kz-crd get secret demo-tls
# TYPE kubernetes.io/tls   DATA 3
```

Secret 里 3 个 key：`tls.crt`、`tls.key`、`ca.crt`（自签证书自己就是 CA）。

证书内容：

- `subject=` 与 `issuer=` **为空**——selfSigned 签的证书没有 CommonName，身份只在 SAN 里
- `X509v3 Subject Alternative Name: DNS:demo.example.com`
- `notBefore` → `notAfter` 正好 90 天

### 删掉 Secret，看它重建

```bash
kubectl -n kz-crd delete secret demo-tls
kubectl -n kz-crd get secret demo-tls -w
```

几秒内重新出现。证据链：

| 证据 | 说明 |
|---|---|
| Certificate `AGE 15m`，Secret `AGE 26s` | Secret 比 Certificate 年轻得多 |
| Event：`Created new CertificateRequest resource "demo-tls-2"` | 第二次签发，编号 `-2` |
| Event：`Stored new private key in temporary Secret "demo-tls-kql8r"` | **重新生成了私钥**，没有复用 |
| 证书 `notBefore` = 删除之后的时间 | 是新签的证书 |

`WaitingForApproval` 是 CertificateRequest 的正常阶段——自签 Issuer 也要走「批准 → 签发」两步。

**没有任何人执行「重建 Secret」的命令**，是 controller 发现「spec 说要证书、集群里没有」于是又签了一张。这就是 reconcile。

---

# 五、坑

| 坑 | 现象 | 原因 |
|---|---|---|
| `metadata.name` 不匹配 group/plural | `NamesAccepted False` | CRD 命名铁律 `<plural>.<group>` |
| 字段名写错 | warning + `no change`，字段消失 | 被剪枝；默认 warning 容易被忽略 |
| 加 status 子资源时漏写 schema | status 写不进去 | 未在 `properties` 中声明的字段会被剪枝 |
| 主资源 patch status | `no change` | 启用子资源后主资源忽略 status |
| 用 `kubectl get all` 找 CR | 看不到 | `all` 类别不含自定义资源 |

---

# 六、考纲定位

考纲 Cluster Architecture（25%）域：

> **Understand CRDs, install and configure operators**

要求动词是 Understand + install + configure，比 Kustomize 的 `Use` 高一级。这一块值得认真掌握：

| 内容 | 考试需要程度 |
|---|---|
| 认识 CRD / CR / Operator 的关系 | 必会 |
| 能读懂一个 CRD 的 YAML（group/kind/schema） | 必会 |
| 用 `apply -k` 或 `helm install` 装 Operator | 必会 |
| 创建 CR 并验证 operator 产生效果 | 必会 |
| 手写完整 CRD（schema 细节、多版本） | 了解 |
| reconcile 内部实现、写 controller | 超纲 |

---

# 七、速记卡片

```
CRD 类型 / CR 实例 / Operator 行为   CRD 本身什么都不做
metadata.name = <plural>.<group>
超范围 → 422 拒绝      未知字段 → warning + 剪枝（no change）
status 子资源：主资源改不动，--subresource=status 才能写
reconcile：监听 → 对比 → 执行 → 回写 status → 循环（水平触发）
删掉控制器建的资源 → 它会重建，这就是 Operator 与脚本的区别
cert-manager：Issuer + Certificate → 自动生成 kubernetes.io/tls Secret
```

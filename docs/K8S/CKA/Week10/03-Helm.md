---
title: "Helm 基础"
sidebar_position: 3
---

# Helm 基础

> 环境：Helm 3.x，集群 v1.36.7，chart `podinfo/podinfo 7.0.0`
> 所有结论均来自本集群实测

## 核心认知

| 认知 | 一句话 |
|---|---|
| Helm 是**包管理器 + 模板引擎** | 渲染 Go template 生成 YAML，再交给 apiserver |
| 三个对象 | Chart（包）、Release（实例）、Repository（仓库） |
| Helm 3 **没有 Tiller** | 只是个客户端，状态存在目标命名空间的 Secret 里 |
| **有状态** | 每次 install/upgrade/rollback 都记一条 revision |
| `--set` **覆盖** `-f` | 命令行优先级最高 |
| rollback = 重新 apply | 拿历史版本的完整 manifest 再提交一次，不是「撤销补丁」 |

---

# 一、与 Kustomize 的分工

| | Helm | Kustomize |
|---|---|---|
| 定制方式 | 覆盖 `values.yaml`（变量替换） | 叠加 patch（结构合并） |
| 输入形态 | Go template 模板 | 完整或部分 manifest |
| 是否记录状态 | **是**，每次操作记一条 revision | 否，纯渲染 |
| 回滚 | 内置 `helm rollback` | 无，靠 Git |
| 依赖管理 | 支持（`dependencies`） | 不支持 |

**Kustomize 改 YAML，Helm 管生命周期。** 两者都不在集群里跑东西，最终都是把 YAML 交给 apiserver。

---

# 二、三个对象

| 对象 | 是什么 | 类比 |
|---|---|---|
| **Chart** | 模板集合（`Chart.yaml` + `values.yaml` + `templates/`） | 一个 rpm 包 |
| **Release** | Chart 在集群里的一次安装实例 | 一次 `dnf install` 的已装状态 |
| **Repository** | 存放 Chart 的 HTTP 索引服务 | 一个 yum 源 |

同一个 Chart 可安装多次产生多个 Release，互不干扰。

---

# 三、命令流水（实测）

## 3.1 仓库与查询

```bash
helm repo add podinfo https://stefanprodan.github.io/podinfo
helm repo update
helm search repo podinfo
helm show chart podinfo/podinfo      # Chart.yaml 内容
helm show values podinfo/podinfo     # 默认 values
```

`repo add` 只把索引缓存在 `~/.cache/helm/repository/`，**不下载 Chart**。

**`show values` 是使用 Helm 最重要的一步**——不看 values 就 `--set`，等于闭着眼睛改配置。

## 3.2 安装

```bash
helm install my-app podinfo/podinfo -n kz-helm --create-namespace
```

参数顺序：`helm install <release 名> <chart 引用>`。

安装后会打印一段 `NOTES:`，内容来自 chart 的 `templates/NOTES.txt`，是模板渲染出来的。

## 3.3 升级与回滚

```bash
helm upgrade my-app podinfo/podinfo -n kz-helm --set replicaCount=3
helm history my-app -n kz-helm
helm rollback my-app 1 -n kz-helm
helm uninstall my-app -n kz-helm
```

**`rollback` 的参数是 revision 号，不是「回退几步」。** `helm rollback my-app 1` 意为「回到 revision 1」。

> **值优先级：chart 默认值 < `-f` 文件（多个时后者覆盖前者）< `--set`（最高）。生产基线只写进 `-f`，`--set` 只作临时覆盖——它不持久化，下次 upgrade 忘带就会悄悄回退。**

---

# 四、Release 状态存在哪

```bash
kubectl -n kz-helm get secret -l owner=helm
```

```
NAME                           TYPE                 DATA
sh.helm.release.v1.my-app.v1   helm.sh/release.v1   1
```

- `v1` 是版本号，每次操作新增一条 `v2`、`v3`……
- 里面存的是 `base64(gzip(JSON))`，包含该版本的完整 manifest 与 values
- `rollback` 就是读取旧的 Secret 内容重新 apply

**这就是 Helm 3 无 Tiller 后仍能回滚的原因：状态在 Secret 里，不在内存里。**

反过来说，删掉这些 Secret 会让 Helm「失忆」——`helm list` 看不到该 release，但集群里的工作负载还在。这是 Helm 的经典踩坑场景。

---

# 五、history 的四种 STATUS

| STATUS | 含义 |
|---|---|
| `deployed` | 当前生效的版本，同一时刻只有一个 |
| `superseded` | 被后续操作取代的历史版本 |
| `failed` | 该次操作失败（渲染错、资源创建失败） |
| `pending-upgrade` | 升级进行中卡住（进程被杀会留在此状态） |

实测序列（5 条 revision）：

```
1  Install complete      superseded
2  Rollback to 1         superseded    ← 空转，但照样记录
3  Upgrade complete      superseded
4  Rollback to 1         deployed
5  Upgrade complete      deployed
```

两条规律：

1. **历史只增不减**，连「无实质变化」的操作也留痕
2. **rollback 本身也是一条新 revision**，不是把旧记录删掉

## 5.1 rollback 会重建 Pod

rollback 后实测：

```
my-app-podinfo-7ccbd5bd7-l6xz9   1/1   Running   0   89s   10.244.58.197   k8s-node02
```

`AGE 89s` 说明这是新建的 Pod，且换了节点。原因是副本数 3 → 1，ReplicaSet 缩容时只保留一个。

**rollback 不是「改字段」，而是拿完整 manifest 重新 apply**，所以会产生新 Pod，不是把旧 Pod 改回来。

---

# 六、坑

| 坑 | 现象 | 原因 |
|---|---|---|
| 未升级就 rollback | `Rollback was a success` 但什么都没变 | 只有 1 条 revision，回滚到当前版本等于原地重写 |
| `--set image.tag=1.10` | 镜像 tag 变成 `1.1` | `--set` 会推断类型，浮点数截断；需用 `--set-string` |
| 删掉 release Secret | `helm list` 空，但工作负载还在 | Helm 状态靠 Secret，删了即失忆 |
| 用 `--set` 承载生产配置 | 下次 upgrade 值消失 | 命令行值不持久化 |
| `kubeVersion` 不满足 | install 直接失败 | Chart 声明了最低集群版本 |

---

# 七、podinfo 的 faults：现成的故障靶子

`podinfo` 的 values 里有内置故障注入开关，后续排障练习可直接用：

```yaml
faults:
  delay: false       # 请求延迟
  error: false       # HTTP 500
  unhealthy: false   # liveness 失败 → 重启
  unready: false     # readiness 失败 → 不就绪
```

`unready: true` 让 Pod 一直不 Ready（Service 摘除后端），`unhealthy: true` 触发 CrashLoop，`error: true` 让 HTTP 返回 500。比自建故障省事。

---

# 八、考纲定位

考纲 Cluster Architecture（25%）域：

> **Use Helm and Kustomize to install cluster components**

| 内容 | 考试需要程度 |
|---|---|
| `helm repo add` / `search` / `install` | 必会 |
| `helm show values` → `-f` 定制 | 必会 |
| `helm list` / `upgrade` / `rollback` / `uninstall` | 必会 |
| `--set` 与 `-f` 的优先级 | 必会（易错） |
| Release 状态存 Secret | 理解即可 |
| 写 Chart、模板语法 | 超纲 |

---

# 九、速记卡片

```
Chart 包 / Release 实例 / Repo 源
helm install <release> <chart> -n <ns> --create-namespace
helm upgrade --install 可一步完成首次安装与升级
优先级: chart values < -f（后者覆盖前者） < --set
rollback <revision 号>，它本身也是新 revision
状态在 Secret sh.helm.release.v1.<release>.v<N>
helm get values -a 看全部生效值（含默认）
```

---
title: "etcd 备份恢复 · 节点维护 · 证书 · 集群升级"
sidebar_position: 1
---

# etcd 备份恢复 · 节点维护 · 证书 · 集群升级

> 环境：kubeadm v1.36.3 → v1.36.7（Fedora 44，containerd 2.3.3，Calico）
> 本笔记所有结论均来自本集群实测

## 核心认知

| 认知 | 一句话 |
|---|---|
| etcd 是唯一状态源 | 集群 = etcd 里的键值对 + 节点上的容器 + PV 里的数据 |
| 快照是控制面备份 | 不含镜像，不含 PV 业务数据 |
| 备份可在线，恢复必须离线 | `snapshot save` 热备；`restore` 要求目标目录不被占用 |
| **恢复后必须重启控制面组件** | revision 会倒退，内存里的缓存不可信 |
| 升级 = 换二进制 + 换镜像 | 换的是 kubeadm/kubelet/kubectl 的包 + 控制面容器镜像 |
| kubelet 可老不可新 | 比 apiserver 旧最多 3 个 minor |

---

# 一、etcd 备份

## 1.1 快照里有什么

| 包含 | 不包含 |
|---|---|
| 所有 API 对象（Pod / Service / PVC / RBAC …） | 容器镜像 |
| Secret / ConfigMap 明文 | PV 里的业务数据 |
| Node 注册信息、Lease | 节点上的文件系统 |

## 1.2 命令（三件套证书）

```bash
etcdctl --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  snapshot save /root/etcd-snap-$(date +%F).db
```

| 参数 | 说明 |
|---|---|
| `--endpoints=:2379` | **客户端端口**（2380 是 peer 端口，连错报超时） |
| `--cert/--key` | 用 `server.crt` / `server.key`（对应 2379 的 client 流量） |
| 三个证书参数 | 缺任一都会报超时，**不是"证书错"** |

**不要把快照存进 `/var/lib/etcd/`** —— 那是数据目录，混放会影响排障。

## 1.3 验证快照（四列都要看）

```bash
etcdutl snapshot status /root/etcd-snap-$(date +%F).db -w table
```

```
+----------+----------+------------+------------+
|   HASH   | REVISION | TOTAL KEYS | TOTAL SIZE |
+----------+----------+------------+------------+
| 3e7821d7 |  6498266 |       1482 |      17 MB |
+----------+----------+------------+------------+
```

| 列 | 判据 |
|---|---|
| `REVISION` | 太小（几十）说明备份抓的是空集群 |
| `TOTAL KEYS` | 应与 `kubectl get all -A` 的量级相当 |
| `TOTAL SIZE` | 空集群只有几 MB |

## 1.4 工具分家：etcdctl vs etcdutl（3.6 起）

```
Deprecated: Use `etcdutl snapshot status` instead.
```

| 操作 | 3.5 及以前 | **3.6 起** |
|---|---|---|
| 查看快照 | `etcdctl snapshot status` | **`etcdutl snapshot status`** |
| 恢复快照 | `etcdctl snapshot restore` | **`etcdutl snapshot restore`** |

原因：`status` / `restore` 是**离线操作**，不需要连 etcd，却被放在在线客户端 `etcdctl` 里容易误导。

## 1.5 关于证书的一个反直觉结论

实测：用 `peer.crt` / `peer.key` 连 2379 **也能成功**。

| 方向 | 校验什么 | 不校验什么 |
|---|---|---|
| 客户端 → 服务端 | 签发 CA、EKU 含 `ClientAuth` | **不校验客户端证书的 SAN** |
| 服务端 → 客户端 | 签发 CA、**服务端证书 SAN 含目标 IP** | 不校验服务端"名字" |

kubeadm 生成的 `peer.crt` 的 EKU 是 `ServerAuth, ClientAuth`，所以能当客户端证书用。

> **但这不代表可以乱用**：换一套环境（peer 证书只有 `ServerAuth`）就会失败。规范写法是唯一可移植的。

---

# 二、etcd 恢复

## 2.1 两个硬前提

| 前提 | 后果 |
|---|---|
| **不能恢复到正在使用的 data-dir** | `data-dir "/var/lib/etcd" is not empty` |
| **恢复期间 apiserver 会挂** | 所有 `kubectl` 报错，这是必然现象 |

## 2.2 恢复流程

**做法：恢复到新目录，只改 etcd.yaml 的 hostPath。** 原数据完整保留，出问题改回一行就能回退。

```bash
grep -n '/var/lib/etcd' /etc/kubernetes/manifests/etcd.yaml
```

```
18:    - --data-dir=/var/lib/etcd        ← 容器内路径，不改
75:    - mountPath: /var/lib/etcd        ← 容器内挂载点，不改
91:      path: /var/lib/etcd             ← hostPath，只改这里
```

**为什么只改一处**：hostPath 决定"宿主的哪个目录映射进容器"，容器内看到的仍是 `/var/lib/etcd`，所以 `--data-dir` 和 `mountPath` 都不用动。

七步顺序，缺一步都要还债：

```
① 停 kube-apiserver          mv manifest 到 /root/
② etcdutl snapshot restore   --data-dir=/var/lib/etcd-restore
③ 改 etcd.yaml 的 hostPath   只改第 91 行
④ 等 etcd healthy            etcdctl endpoint health
⑤ 放回 apiserver manifest    等 readyz 通过
⑥ 重启 controller-manager、scheduler
⑦ 重启所有 kubelet
```

```bash
# ①
sudo mv /etc/kubernetes/manifests/kube-apiserver.yaml /root/

# ②
etcdutl snapshot restore /root/etcd-snap-$(date +%F).db \
  --data-dir=/var/lib/etcd-restore

# ③
sudo cp /etc/kubernetes/manifests/etcd.yaml /root/etcd.yaml.bak
sudo sed -i 's|^      path: /var/lib/etcd$|      path: /var/lib/etcd-restore|' \
  /etc/kubernetes/manifests/etcd.yaml

# ④
etcdctl --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key endpoint health

# ⑤
sudo mv /root/kube-apiserver.yaml /etc/kubernetes/manifests/
sleep 40 && kubectl get --raw='/readyz'

# ⑥
for c in kube-controller-manager kube-scheduler; do
  sudo crictl stop $(sudo crictl ps --name $c -q | head -1) 2>/dev/null
done

# ⑦
sudo systemctl restart kubelet
```

## 2.3 为什么第 ⑥⑦ 步不能省

**跳过 ⑥（不重启 apiserver）**：

```
etcd revision 倒退（restore 到旧版本）
   ↓
apiserver 的 watch cache 记着更高的 revision（如 6282578 > 6277390）
   ↓
所有一致性检查失败：required revision is a future revision
   ↓
LIST 返回已不存在的"幻影对象"，单对象 GET 返回真实对象
```

实测证据：

```bash
kubectl -n kube-system get pods              # LIST，走 watch cache
# etcd-k8s-master  uid=d0b74249  phase=Running   ← 幻影

kubectl -n kube-system get pod etcd-k8s-master   # GET，直读 etcd
# uid=f0b08cac  phase=Pending                     ← 真实
```

**跳过 ⑦（不重启 kubelet）**：

```
kubelet 内存里记着旧镜像 Pod 的 UID，反复 DELETE 一个 etcd 里不存在的对象
statusManager 里的条目对不上，镜像 Pod 永远停在 Pending
status.resourceVersion 从创建起不再增长
```

## 2.4 三层验收

| 层 | 命令 | 判据 |
|---|---|---|
| 缓存一致 | LIST 与 GET 比 UID | 同一 UID |
| 状态回写 | `-o jsonpath='{.status.containerStatuses[*].ready}'` | `true`，且 `resourceVersion` 在增长 |
| **数据真回退** | `kubectl get ns \| grep <快照后创建的对象>` | **消失** |

前两层只能说"服务活着"，**第三层才是恢复成功的唯一硬证据**。

---

# 三、节点维护：cordon / drain / uncordon

## 3.1 三个命令

| 命令 | 做什么 | 动已有 Pod |
|---|---|---|
| `cordon` | 打 `spec.unschedulable: true` | 不动，只是新 Pod 不上来 |
| `drain` | **先 cordon，再逐个驱逐** | 驱逐 |
| `uncordon` | 取消标记 | **不会把 Pod 搬回来** |

```bash
# cordon：只关调度门，用于「先观察、暂不驱逐」的场景
kubectl cordon k8s-node02
kubectl get nodes                          # Ready,SchedulingDisabled

# uncordon：重新开门
kubectl uncordon k8s-node02

# drain：维护前的一步到位（内部已含 cordon，不要再手动 cordon）
kubectl drain k8s-node02 --ignore-daemonsets --delete-emptydir-data

# 先看会被谁拦住，不真执行
kubectl drain k8s-node02 --ignore-daemonsets --dry-run=server

# 只驱逐某类 Pod，其余留在节点上
kubectl drain k8s-node02 --ignore-daemonsets --pod-selector='app=web'

# 加超时，避免 PDB 卡住时无限等待
kubectl drain k8s-node02 --ignore-daemonsets --timeout=120s
```

## 3.2 会拦住的四类 Pod

| 类型 | 报错关键词 | 参数 |
|---|---|---|
| DaemonSet 管理 | `cannot delete DaemonSet-managed Pods` | `--ignore-daemonsets` |
| 本地存储（emptyDir/hostPath） | `cannot delete Pods with local storage` | `--delete-emptydir-data` |
| **存活的**裸 Pod | `not managed by a ReplicationController, Job, or DaemonSet` | `--force` |
| PDB 不允许 | `Cannot evict pod as it would violate the pod's disruption budget` | **无参数可绕过** |

**终态 Pod 例外**：`Completed` / `Failed` 的裸 Pod 直接驱逐，**不需要** `--force`（实测：两个 `node-debugger-*` 未加 `--force` 就被驱逐）。

## 3.3 两个容易踩的细节

**① drain 失败也会 cordon**

```
node/k8s-node02 cordoned          ← 先执行了
error: unable to drain node ...   ← 后面才失败
```

节点会留在 `Ready,SchedulingDisabled` 状态，必须手动 `uncordon`。

**② 驱逐 = 删除 + 重建**

```
drain-test-594f84964-24bnc  →  evicted    （node02）
drain-test-594f84964-cgsmm  →  Running    （node01，新 Pod）
```

Deployment 名不变、ReplicaSet 名不变，**Pod 名后缀变了**。`uncordon` 不会让它搬回来。

## 3.4 drain 与 PDB

**PDB（PodDisruptionBudget，中断预算）**：给一组 Pod 声明「自愿中断时至少保留几个」。`minAvailable: 2` 表示任何时候都必须有 2 个可用；`maxUnavailable: 1` 表示最多同时挂 1 个。

```
kubectl delete pod   →  直接删，无视 PDB
kubectl drain        →  Eviction 子资源 → 检查 PDB → 拒绝或放行
```

| 参数/现象 | 结果 |
|---|---|
| `--force` | **对 PDB 无效**（判定在 apiserver 的 Eviction 子资源里，不在 kubectl 侧） |
| `--disable-eviction=true` | 让 drain 退回用 `delete`，绕过 PDB，等于主动放弃可用性保护 |
| 报错 `Cannot evict pod as it would violate the pod's disruption budget` | `allowed disruptions` 已为 0，drain 会一直重试直到超时 |

```bash
kubectl get pdb -A          # 看 ALLOWED DISRUPTIONS 列，为 0 时 drain 必然卡住
```

---

# 四、证书

## 4.1 两档有效期

| 类型 | 数量 | 有效期 |
|---|---|---|
| 普通证书 | 11 个 | **1 年** |
| CA（`ca` / `etcd-ca` / `front-proxy-ca`） | 3 个 | **10 年** |

## 4.2 11 个证书分四组

| 组 | 证书 | 用途 |
|---|---|---|
| apiserver 服务端 | `apiserver` | 客户端连 6443 时验证服务端 |
| apiserver 的客户端证书 | `apiserver-kubelet-client`、`apiserver-etcd-client`、`front-proxy-client` | apiserver 作为客户端连别人 |
| kubeconfig 里的 | `admin.conf`、`controller-manager.conf`、`scheduler.conf`、`super-admin.conf` | 组件身份 |
| etcd 的 | `etcd-server`、`etcd-peer`、`etcd-healthcheck-client` | 由 `etcd-ca` 签发 |

## 4.3 两种查法

```bash
sudo kubeadm certs check-expiration          # 汇总，带剩余天数和签发 CA
sudo openssl x509 -in <file> -noout -dates -subject   # 单张精确
```

`check-expiration` 的 `CERTIFICATE AUTHORITY` 列很重要——apiserver 由 `ca` 签，etcd 由 `etcd-ca` 签，**续期要用对 CA**。

## 4.4 续期与生效

```bash
sudo kubeadm certs renew apiserver    # 单个
sudo kubeadm certs renew all          # 全部
```

**没有 `renew ca` 子命令**——CA 有效期 10 年，到期只能手工 openssl 重签全部证书。

### 生效范围：逐组件不同

| 证书 | 使用者 | 是否自动重载 |
|---|---|---|
| `apiserver.crt`（serving） | kube-apiserver | **✅ 自动**（`DynamicServingCertificateController` 监视文件） |
| `controller-manager.conf` | controller-manager | ❌ 启动时加载，**必须重启** |
| `scheduler.conf` | scheduler | ❌ 同上 |
| `admin.conf` | kubectl | ✅ 每次执行重读文件 |
| `etcd-server.crt` | etcd | ❌ 必须重启 |

实测：`renew apiserver` 后立刻用 `s_client` 对比——

```
续期前：文件 notAfter = 服务端出示 notAfter = 2027-08-09
续期后：文件 notAfter = 服务端出示 notAfter = 2027-11-26   ← 同时变了
```

**结论：serving 证书自动重载，但规范动作仍是"续期后重启控制面组件"**，因为没法保证每个组件都这么宽容。

## 4.5 kubelet 的证书不归 kubeadm 管

| 证书 | 谁续 | 怎么续 |
|---|---|---|
| 控制面 11 个 | **人** | `kubeadm certs renew` |
| kubelet 客户端证书 | **kubelet 自己** | `rotateCertificates: true`，到期前自动申请 |

所以 `check-expiration` 里**看不到** worker 的 kubelet 证书。

## 4.6 证书过期的报错层级

| 报错 | 层级 | 查什么 |
|---|---|---|
| `x509: certificate has expired` | **TLS 握手** | `openssl x509 -dates` |
| `Unauthorized`（401） | 认证 | token / CN 是否被认可 |
| `Forbidden`（403） | 授权 | RBAC |

证书过期**不是 401**，是握手阶段就断了，请求根本没到业务逻辑。

---

# 五、kubeadm upgrade

## 5.1 版本规则

```
1.36.3 → 1.36.7   ✅ patch 随便跳
1.36.3 → 1.37.2   ✅ 升一个 minor
1.36.3 → 1.38.0   ❌ 必须经过 1.37
1.37.2 → 1.36.9   ❌ 不支持降级
```

**kubelet 不能比 apiserver 新**，可以更老（最多 3 个 minor）。

## 5.2 流程总览

```
  ┌─ 前置：备份 etcd + 预拉镜像 ─┐
  └──────────────┬───────────────┘
                 ↓
  ┌─ Master（首个控制面节点）────────────────────────────┐
  │ drain → 升 kubeadm → upgrade apply → 升 kubelet → uncordon │
  └──────────────────────────────────────────────────────┘
                 ↓
  ┌─ Worker（每台逐次执行）──────────────────────────────┐
  │ drain → 升 kubeadm → upgrade node → 升 kubelet → uncordon  │
  └──────────────────────────────────────────────────────┘
```

**两条泳道只有第三个框不同**：`upgrade apply` vs `upgrade node`。

## 5.3 Master 命令

```bash
# 前置
etcdctl ... snapshot save /root/etcd-pre-upgrade-$(date +%F).db
for img in kube-apiserver kube-controller-manager kube-scheduler kube-proxy; do
  sudo crictl pull registry.aliyuncs.com/google_containers/$img:v1.36.7
done

# 升级
kubectl drain k8s-master --ignore-daemonsets
sudo dnf install -y kubeadm-1.36.7-150500.1.1     # 先只升 kubeadm
kubeadm version -o short                           # 必须已是 v1.36.7
sudo kubeadm upgrade plan
sudo kubeadm upgrade apply v1.36.7
sudo dnf install -y kubelet-1.36.7-150500.1.1 kubectl-1.36.7-150500.1.1
sudo systemctl daemon-reload && sudo systemctl restart kubelet
kubectl uncordon k8s-master
```

## 5.4 Worker 命令（每台）

```bash
# master 上
kubectl drain k8s-node01 --ignore-daemonsets --delete-emptydir-data

# 节点本地
sudo dnf install -y kubeadm-1.36.7-150500.1.1
kubeadm version -o short
sudo kubeadm upgrade node
sudo dnf install -y kubelet-1.36.7-150500.1.1 kubectl-1.36.7-150500.1.1
sudo systemctl daemon-reload && sudo systemctl restart kubelet

# master 上
kubectl get node k8s-node01        # VERSION 应为 v1.36.7
kubectl uncordon k8s-node01
```

## 5.5 四个不能颠倒的顺序

| 约束 | 原因 |
|---|---|
| 先升 kubeadm 二进制，再 `upgrade apply` | 旧 kubeadm 不认识目标版本号 |
| 先控制面，后 worker | kubelet 不能比 apiserver 新 |
| 先 drain，后动 kubelet | kubelet 重启会让本节点 Pod 全断 |
| 先升级完，再 `uncordon` | 否则新 Pod 落到正在重启的节点 |

## 5.6 `upgrade apply` 自动做的三件事

| 动作 | 实测结果 |
|---|---|
| **续期全部证书** | `admin.conf` / `apiserver` → 364 天 |
| **更新 kube-proxy DaemonSet 镜像** | 三节点自动变为 v1.36.7 |
| **重新 apply CoreDNS Deployment** | Pod 重建，版本不变 |

## 5.7 升级期间到底"停"了什么

| 层 | 状态 |
|---|---|
| VM / OS | **不停** |
| kubelet 进程 | 停几秒（`systemctl restart`），**已运行容器继续跑** |
| 控制面容器 | 逐个重建，apiserver 有十几秒 API 中断 |

**已运行的业务 Pod 全程不受影响**；单 master 集群的代价是升级期间 `kubectl` 不可用。HA 集群因其他控制面节点仍在服务，可做到 API 零中断。

## 5.8 错误分流

| 停在哪 | 典型报错 | 根因 | 第一动作 |
|---|---|---|---|
| `upgrade plan` | 目标版本不认识 | kubeadm 二进制没升 | 先 `dnf install kubeadm-...` |
| `upgrade apply` | `Pulling image` 无进展 | 目标镜像不在本地 | 预拉镜像 / 换 `imageRepository` |
| `upgrade apply` | `etcdserver: request timed out` | etcd 起不来 | `crictl ps \| grep etcd` + `journalctl -u kubelet` |
| kubelet 启动 | `failed to run Kubelet: ...` | 配置 / CRI / 凭证 | `journalctl -u kubelet -p err`，**只看最内层** |
| 节点状态 | `Kubelet stopped posting node status` | kubelet 未运行 | `systemctl is-active kubelet` |
| uncordon 后 | Pod 长时间 `PodInitializing` | **目标节点缺镜像** | `describe` 看 Events 是否 `Pulling image` |

---

# 六、踩坑实录

1. **`snapshot status` 在 3.6 已迁到 `etcdutl`**，`etcdctl` 只打一行 Deprecated。恢复命令同理。

2. **`peer.crt` 能当客户端证书用**——EKU 含 `ClientAuth` 即可，与 SAN 无关。用错**不报错**，属隐性错误。

3. **恢复后不重启 apiserver，会看到"两个对象"**：LIST 返回幻影对象，单对象 GET 返回真实对象，`Too large resource version`。

4. **恢复后不重启 kubelet，镜像 Pod 永远 Pending**，`status.resourceVersion` 从创建起不再增长。

5. **`drain` 失败也会 cordon**——记得 `uncordon`，否则节点长期不可调度。

6. **终态裸 Pod 不需要 `--force`**，`--force` 只为"活着的、无控制器管理"的 Pod 准备。

7. **`drain` 会把 Pod 推到别的节点，但镜像不会跟着走**。本次 `my-gw-nginx` 迁到 node02 后卡 6 分钟，从 ghcr.io 拉取耗时 **4 分 16 秒**；`m.daocloud.io/ghcr.io/...` 被拒（不在白名单）。

8. **`upgrade apply` 会重写控制面 manifest**。如果 etcd 的 hostPath 是手工改过的（如指向 `/var/lib/etcd-restore`），升级前必须归位到标准路径，否则 etcd 会带着旧数据启动。

9. **`kubeadm upgrade apply` 期间 `kubectl` 断开是正常的**，不要 Ctrl+C 打断。

---

# 七、自测

**1. 快照包含 PV 里的业务数据吗？**
不包含。快照是控制面备份（etcd 键值），不含镜像和 PV 数据。

**2. `snapshot save` 需要停 etcd 吗？`restore` 呢？**
save 不需要（在线热备）；restore 必须让目标 data-dir 不被占用。

**3. 恢复时改了 three 处 `/var/lib/etcd` 中的哪一处？**
只改 hostPath（第 91 行）。`--data-dir` 和 `mountPath` 是容器内路径，保持不变。

**4. 恢复后为什么必须重启 apiserver？**
revision 倒退，watch cache 里的版本比 etcd 新，一致性检查全部失败，LIST 返回幻影对象。

**5. LIST 和单对象 GET 返回不同 UID，说明什么？**
watch cache 与 etcd 脱节。LIST 走缓存，GET 直读 etcd。

**6. `drain` 报 `cannot delete DaemonSet-managed Pods` 怎么办？**
加 `--ignore-daemonsets`。DaemonSet Pod 不会也不能被驱逐。

**7. 为什么 `--force` 绕不过 PDB？**
PDB 判定在 apiserver 的 Eviction 子资源里，`--force` 只是 kubectl 侧允许删除裸 Pod。绕过需要 `--disable-eviction`。

**8. `kubeadm certs renew apiserver` 后需要重启吗？**
实测不需要（serving 证书自动重载）。但 controller-manager / scheduler / etcd 的证书需要重启，所以规范动作是统一重启。

**9. worker 用 `kubeadm upgrade node` 还是 `apply`？**
`node`。`apply` 会重写控制面静态 Pod manifest，worker 上没有这些文件。

**10. 升级时 `kubectl` 断开十几秒，业务会受影响吗？**
不会。已运行的 Pod 由 kubelet 和 containerd 维持，控制面短暂不可用只影响"新的变更"。

---

# 八、速记卡片

## etcd

```bash
# 备份
etcdctl --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  snapshot save /root/snap.db

# 验证
etcdutl snapshot status /root/snap.db -w table

# 恢复（先停 apiserver）
etcdutl snapshot restore /root/snap.db --data-dir=/var/lib/etcd-restore
# 改 etcd.yaml 的 hostPath → 等 etcd healthy → 起 apiserver
# → 重启 controller-manager / scheduler → 重启 kubelet
```

## 节点维护

```bash
kubectl cordon <node>                                  # 只关调度门
kubectl drain <node> --ignore-daemonsets --delete-emptydir-data
kubectl uncordon <node>                                # 不搬回 Pod
```

## 证书

```bash
kubeadm certs check-expiration
kubeadm certs renew all        # 无 renew ca
# 续期后重启控制面组件
```

## 升级

```bash
# Master
drain → dnf install kubeadm → kubeadm upgrade apply vX.Y.Z
      → dnf install kubelet kubectl → restart kubelet → uncordon

# Worker
drain → dnf install kubeadm → kubeadm upgrade node
      → dnf install kubelet kubectl → restart kubelet → uncordon
```

## 判据速查

| 现象 | 结论 |
|---|---|
| `data-dir ... is not empty` | 不能恢复到在用目录 |
| LIST 与 GET 的 UID 不同 | apiserver watch cache 过期 |
| `status.resourceVersion` 不增长 | kubelet 状态回写卡住 |
| `Ready,SchedulingDisabled` | 被人 cordon 了，不是故障 |
| `cannot delete DaemonSet-managed Pods` | 缺 `--ignore-daemonsets` |
| `x509: certificate has expired` | TLS 层，不是 401 |

---

# 九、文档索引

| 主题 | 路径 |
|---|---|
| etcd 运维与恢复 | `/docs/tasks/administer-cluster/configure-upgrade-etcd/` |
| 安全驱逐节点 | `/docs/tasks/administer-cluster/safely-drain-node/` |
| kubeadm 证书管理 | `/docs/tasks/administer-cluster/kubeadm/kubeadm-certs/` |
| kubeadm 升级 | `/docs/tasks/administer-cluster/kubeadm/kubeadm-upgrade/` |
| 版本偏斜策略 | `/docs/setup/release/version-skew-policy/` |

> 注意：K8s 文档改版频繁，靠记忆中的 URL 容易踩空。可靠做法是从 `/docs/tasks/` 逐层下钻，或用站内搜索关键词。

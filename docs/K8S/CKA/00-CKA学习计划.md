---
title: CKA 学习计划
sidebar_position: 1
---

# CKA 学习计划

> 数据来源：WorkBuddy 项目看板「CKA 备考总计划」及其 16 个周任务，快照时间 **2026-11-15**。
> 看板是唯一事实来源，本页可能滞后；进度有变化以看板为准。

这个计划是全程在 AI 辅助下排的，周次划分、考点对照和时间安排都是，具体实验由我自己在集群上做。

## 进度总览

**10 / 16 个周任务完成**（Week 0 ~ Week 8），下一步是 Week 9A 的排障练习。表里的 ✅ 有 11 个，比看板多 1 个：Week 5B 是 Week 5 的子任务，看板上不单独计数。最后一行「机动」是计划页自己加的缓冲周，也不在 16 个周任务里。

一条主干：先用四周把集群从零搭起来、把核心对象跑一遍，再用 Week 5~6 打通网络与存储，最后把 30% 权重的排障拆成两周专门练。轻量内容（配置、密钥、控制器）不单独占周，压在对应周里。

## 周次与时间表

| 周次 | 主题 | 计划时间 | 状态 |
|---|---|---|---|
| Week 0 | 准备阶段：环境搭建与基础概念 | 8 月 | ✅ 完成 |
| Week 1 | 集群架构与控制平面组件 + kubeadm | 8 月 | ✅ 完成 |
| Week 2 | 核心概念：Pod / Node / Namespace | 08-22 ~ 08-25 | ✅ 完成 |
| Week 3 | 配置与密钥：ConfigMap / Secret / 资源限制 | 09-01 ~ 09-05 | ✅ 完成 |
| Week 4 | 工作负载与发布：Deployment / RS / DaemonSet / Job | 10-03 ~ 10-04 | ✅ 完成 |
| Week 5 | 服务与网络：Service / Ingress / NetworkPolicy | 10-06 收尾 | ✅ 完成 |
| Week 5B | Gateway API：GatewayClass / Gateway / HTTPRoute | 10-06 起 | ✅ 完成 |
| Week 6 | 存储与 Volume：PV / PVC / StorageClass | 10-12 | ✅ 完成 |
| Week 7 | 调度与自动伸缩：NodeSelector / Taint / Affinity / HPA | 10-19 ~ 10-31 | ✅ 完成 |
| Week 8A | 认证与鉴权：身份 / RBAC / 验证排障 | 11-01 ~ 11-08 | ✅ 完成 |
| Week 8B | 身份与凭证：SA token / 证书 / PSA | 11-09 ~ 11-15 | ✅ 完成 |
| Week 9A | 排障基础：应用与网络（Troubleshooting 30% · 应用侧） | 11-16 ~ 11-22 | ⬜ 待开始 |
| Week 9B | 排障进阶：集群与节点（Troubleshooting 30% · 集群侧） | 11-23 ~ 11-29 | ⬜ 待开始 |
| Week 10A | etcd 备份 / 集群维护 / Helm | 11-30 ~ 12-06 | ⬜ 待开始 |
| Week 10B | Kustomize / CRD / Operator | 12-07 ~ 12-13 | ⬜ 待开始 |
| Week 11 | 模拟考试与弱项补强 | 12-14 ~ 12-20 | ⬜ 待开始 |
| Week 12 | killer.sh 第 2 次 + 冲刺 + 考前 | 12-21 ~ 12-27 | ⬜ 待开始 |
| 机动 | 补漏与回顾，不放新内容 | 12-28 ~ 01-03 | ⬜ 待开始 |

> 考试窗口：**2027-01-04 ~ 01-17**，尚未预约。
> 万一首考不过，到 01-31 之前还来得及用掉第二次机会，春节（2027-02-06）前可以彻底收口。
> 原计划 Week 10A 和 10B 挤在一周，重排后各占一周，Kustomize / CRD / Operator 这块新考纲内容有整周时间。

## 进度偏差与重排

原计划是 2026-10-09 定的。Week 7 实际用了 10-19 到 10-31，Week 8 拆成 8A/8B 又用了两周（11-01 到 11-15），比原计划晚约两周半。

**2026-11-15 已按新节奏重排**：剩余六周从 11-16 开始每周一周，12-28 起留一周机动，考试窗口定在 2027-01-04 到 01-17。这样比原计划宽松，Week 10B 也从「半周」变成整周。

重排时优先保证两件事：故障排除有整整两周（9A/9B），考前有一周专门补漏。顺序本身按权重排，不受日期影响，见 [复习路线图](./02-复习路线图.md)。

Week 7 和 Week 8 的实际内容看这两周的笔记：[调度约束](./Week7/01-调度约束.md)、[指标与弹性伸缩](./Week7/03-指标与弹性伸缩.md)、[认证与鉴权](./Week8/01-认证与鉴权.md)。

## 考纲对照结论（2026-10-09 核定）

原计划基于旧考纲。按 `CKA_Curriculum_v1.35.pdf` 逐条核对后，2024-11 新增的三条考点处理如下：

| 新增考点 | 处理 |
|---|---|
| Gateway API | ✅ 已补：Week 5B |
| Kustomize + CRD / Operator | ✅ 已补：Week 10B |
| HA 控制面 + CNI/CSI/CRI 扩展接口 | ✅ 已补：Week 11 纸面补漏 |

其余四个领域（Storage / Troubleshooting / Workloads / Services & Networking）覆盖完整。

> 这份对照是按 **v1.35** 考纲做的。考试环境已在 2026-09 升到 **v1.37**，权重未变，但考前建议用官方 curriculum 再核一次。

## 四条铁律

1. 能用命令式（`kubectl create` / `apply` / `run`）就不手写 YAML
2. 学会查 `kubernetes.io/docs`
3. 善用 `kubectl explain`
4. 考场时间管理：先易后难，标记跳过

## 两条纪律

1. **Troubleshooting 占 30%，突击练不出手感**：所以 Week 9 拆成 9A/9B 两周，且从 Week 6 起每周末抽 30 分钟做一次排障小练习
2. **Week 10A 的优先级**：etcd 备份恢复 ＞ drain/cordon ＞ kubeadm upgrade ＞ 证书续期 ＞ Helm（权重最低，可降级为纸面准备）

## 看板里但不属于 CKA 主线的任务

- 【拓展·非考纲】kube-proxy 规则链深挖：iptables / nftables / IPVS（待开始）
- K8S 集群可观测体系搭建：Prometheus + Grafana → OpenTelemetry → VictoriaMetrics 三阶段（待开始）

这两条不影响考试，属于能力补强，做完 CKA 主线再说。

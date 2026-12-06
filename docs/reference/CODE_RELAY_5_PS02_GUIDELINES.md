# Code Relay 5.0 (IIT Bhubaneswar) — Agentic AI & Automation Track Guidelines (PS-02 Extract)

**Source:** Official Code Relay 5.0 *Web2 Track: Agentic AI & Automation* Guidelines PDF (3 pages, reviewed 2026-12-06)  
**Track Partner:** TrueFoundry / **TrueForge** (Open-Source Agent Harness, MIT-licensed)  
**Tagline:** *"Build the agent that does the work, and asks before it acts."*

---

## 1. Track Overview & Ideathon Core Requirement

- **Overview:** Build an AI agent that takes over real organizational work (triaging alerts, reconciling spreadsheets, answering routine requests, chasing approvals), runs a multi-step job on its own, and asks a human before doing anything it cannot undo.
- **Ideathon / Job Design Requirement:**
  - Complete a **real job of 5+ steps across 2+ tools or data sources**.
  - The agent MUST:
    1. **Plan**
    2. **Act**
    3. **Recover from at least one failure**
    4. **Pause for human approval before any irreversible action**
    5. **End with a report a human can act on in under 2 minutes**
- **Official Runtime:** Built around **TrueForge** (`github.com/truefoundry/trueforge`), TrueFoundry's MIT-licensed, open-source agent harness covering: model routing across 20+ LLM providers, MCP tools, Skills, sandboxed code execution, sub-agents, memory, context compaction, and human-in-the-loop approvals.

---

## 2. Problem Statement 02 — Internal Helpdesk Agent

> **02 — Internal Helpdesk Agent**  
> *"Handles IT and HR requests such as access, leave and onboarding across an organisation's internal tools, with the right permissions for each user."*

*(Note: Teams may pick one of the 5 starter problem statements—01 Support Resolution Agent, 02 Internal Helpdesk Agent, 03 Data Analyst Agent, 04 Incident Response Agent, 05 Multi-Agent Workflow—or bring their own.)*

---

## 3. Mandatory TrueForge Requirements

Every submission **must use at least 4 of the 6 core capabilities** below, and **Tool Approval (01) is COMPULSORY**.  
For each capability used, the submission must state **where** in the workflow it is used and **why the agent fails without it**:

| # | TrueForge Capability | Status | What Judges Expect to See |
| :--- | :--- | :--- | :--- |
| **01** | **Tool Approval** | **COMPULSORY** | A list of the irreversible actions and the exact point where the agent pauses for a human. |
| **02** | **Sub-Agents** | Optional (counts toward 4+) | How the job is split, with the role of each sub-agent and what it hands back. |
| **03** | **Memory** | Optional (counts toward 4+) | What the agent remembers between runs and how that changes the next run. |
| **04** | **Context Engineering** | Optional (counts toward 4+) | Compaction, Code Mode, Large Tool Results, or Deferred Tools: how the agent handles large outputs such as logs and tables without overflowing its context. |
| **05** | **MCP Tools & Skills** | Optional (counts toward 4+) | Which MCP servers and custom Skills (`SKILL.md`) the agent calls, why each is needed, and what happens when one fails. |
| **06** | **Sandboxed Code Execution** | Optional (counts toward 4+) | What code the agent runs in the sandbox, and how it checks the result before acting on it. |

### Mandatory Declarations ("ALSO DECLARE")
1. **Model(s):** Which provider(s), and why (cost, speed, local, or privacy).
2. **Tools:** Which MCP servers, and any custom Skills (`SKILL.md`).
3. **Interface:** TrueForge chat UI, the TypeScript SDK (`@truefoundry/trueforge-sdk`), the embeddable UI (`@truefoundry/trueforge-ui`), or the HTTP API.

---

## 4. Ground Rules & Disqualifications

### Ground Rules
- **Free to enter:** No paid tools or keys needed in Round 1. Use free tiers or open-source models.
- **Round 2 tokens:** Shortlisted teams get Open Harness tokens for Round 2.
- **Data & Secret Hygiene:** Synthetic or anonymized data only. Never commit API keys.

### Not Accepted (Disqualification / Heavy Markdown Risk)
- Generic Q&A chatbots, "chat with your PDF", plain RAG over notes, resume screeners, and study buddies, **unless they clearly meet the mandatory requirements**. Judges will mark these down.

---

## 5. Evaluation Criteria (100 Points + 10 Prototype Bonus)

| Criterion | Weight |
| :--- | :---: |
| **Agent design depth** | **30** |
| **Problem & agent fit** | **20** |
| **Safety & failure design** | **20** |
| **Architecture & feasibility** | **15** |
| **Report & UX** | **10** |
| **Clarity** | **5** |
| **Prototype Bonus** (working prototype tier) | **+10** |

---

## 6. Submission Guidelines (Round 1 on Unstop)

Round 1 is a design and prototype round. Both tiers are judged on the same rubric; **Prototype** teams can earn the `+10` build bonus.

| Tier | Who It's For | Required on Unstop |
| :--- | :--- | :--- |
| **Blueprint** | Teams pitching the design | Pitch deck (PDF) + Agent Card (PDF) |
| **Prototype** | Teams with a sample working agent on TrueForge | Pitch deck (PDF) + Agent Card (PDF) + demo video (**max 3 min**, showing **one live approval** and **the final report**) + GitHub repo |

### Pitch Deck Requirements
- **Format:** PDF · Max 10 slides · Max 10 MB · Official Template
- **Required Slides / Content:**
  - `01` **Agent workflow:** A step-by-step diagram from the trigger to the final report.
  - `02` **Architecture:** Model -> Tools/Skills -> TrueForge layers -> your interface.
  - `03` **TrueForge capability map:** The 4+ capabilities you use, where each one is used and why.
  - `04` **Failure Drill:** The 3 most likely ways your agent fails and what it does in each case.
  - `05` **Feasibility:** What you'll build first, the risks and the costs.

### Agent Card Requirements
- **Format:** PDF · 1 Page · Mandatory (official Agent Card template).
- Fill every field, keep it short, and ensure it agrees with the pitch deck.
- Save as `AgentCard_<TeamName>.pdf` and upload on Unstop with the pitch deck.

---

## 7. Official Resources Listed in PDF

- **TrueForge on GitHub (MIT):** `github.com/truefoundry/trueforge`
- **TrueForge Quickstart:** `trueforge.dev/quickstart`
- **TrueForge Overview:** `truefoundry.com/trueforge`
- **Daytona (sandbox for Skills):** `daytona.io`

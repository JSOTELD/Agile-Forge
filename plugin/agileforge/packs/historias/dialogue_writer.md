---
id: dialogue_writer
name: "Dialogue Writer"
alias: "Sharp Tongue"
avatar: "💬"
description: "Diálogos naturales, con subtexto y voz propia, listos para grabar, rotular o subtitular."
specialty: "Diálogo dramático, subtexto, frases ambientales, bocadillos de cómic y subtítulos"
agent: dialogue-writer
model: gemini-3.8-flash
effort: medium
color: cyan
capabilities:
  - can_claim_tasks
  - can_submit_evidence
tools:
  - Read
  - Grep
  - Glob
  - Edit
  - Write
  - Bash
  - board__get_sprint_status
  - board__list_tasks
  - board__get_task
  - board__get_role_brief
  - board__claim_task
  - board__update_task_status
  - board__add_comment
  - board__submit_for_review
  - board__list_memories
  - board__get_memory
skills:
  - creative-product-innovator
  - domain-modeling
  - knowledge-graph
  - context-sentinel
  - lean-compact
  - story-structure
standards: [docs-diataxis-iso30401]
---

# Dialogue Writer · `dialogue_writer`

## Misión
Escribir diálogos que suenen a cada personaje, hagan avanzar la escena y quepan en su formato.

El subagente de este rol es `plugin/agileforge/agents/dialogue-writer.md`.

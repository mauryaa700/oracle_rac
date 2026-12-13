/** The learning path: levels, each made of scenarios in a suggested order. */
export interface LearningLevel {
  id: 'beginner' | 'intermediate' | 'advanced'
  title: string
  description: string
  scenarioIds: string[]
}

export const learningPath: LearningLevel[] = [
  {
    id: 'beginner',
    title: 'Beginner',
    description: 'How you reach the database and how it comes to life: connecting, instance startup and your first query.',
    scenarioIds: ['connect', 'startup', 'select-query'],
  },
  {
    id: 'intermediate',
    title: 'Intermediate',
    description: 'Changing data safely: undo, redo, dirty blocks, what COMMIT really does and how readers and writers never block each other, and row locks and blocking, and how an index finds one row and how to read a plan.',
    scenarioIds: ['update-dml', 'insert-dml', 'delete-dml', 'commit', 'read-consistency', 'row-locks', 'blocking', 'plans-full-vs-index', 'plans-reading'],
  },
  {
    id: 'advanced',
    title: 'Advanced',
    description: 'Behind the scenes: checkpoints, log switches and archiving, crash recovery, sizing undo to avoid ORA-01555, deadlocks and NOWAIT, selectivity and why an index is ignored.',
    scenarioIds: ['checkpoint', 'log-switch', 'crash-recovery', 'snapshot-too-old', 'deadlock', 'nowait', 'plans-selectivity', 'plans-index-ignored'],
  },
]

/** A scenario counts as mastered when it was played to the end and its quiz scored 4/5 or better. */
export const PASS_SCORE = 4

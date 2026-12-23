/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { createInterface } from 'node:readline/promises'
import { CliError } from './auth.js'

export interface TextPromptOptions {
  label: string
  defaultValue?: string
  placeholder?: string
  required?: boolean
  validate?: (value: string) => string
}

export interface ChoicePromptOptions<T extends string> {
  label: string
  choices: readonly T[]
  defaultValue: T
  descriptions?: Partial<Record<T, string>>
  listStyle?: boolean
}

function resolveChoiceSelection<T extends string>(
  rawInput: string | undefined,
  promptOpts: ChoicePromptOptions<T>
): T {
  const trimmed = rawInput?.trim() ?? ''
  if (!trimmed) {
    return promptOpts.defaultValue
  }
  const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ')
  const exactMatch = promptOpts.choices.find(
    (c) => c.toLowerCase().replace(/\s+/g, ' ') === normalized
  )
  if (exactMatch) {
    return exactMatch
  }
  if (/^[1-9]\d*$/.test(trimmed)) {
    const idx = Number(trimmed) - 1
    if (idx >= 0 && idx < promptOpts.choices.length) {
      return promptOpts.choices[idx]!
    }
  }
  throw new CliError(
    `Invalid selection '${trimmed}'. Expected one of: ${promptOpts.choices.join(', ')}.`
  )
}

export interface Prompter {
  askText: (options: TextPromptOptions) => Promise<string>
  askChoice: <T extends string>(options: ChoicePromptOptions<T>) => Promise<T>
  close: () => void
}

export function createReadlinePrompter(options?: {
  input?: NodeJS.ReadableStream
  output?: NodeJS.WritableStream
  useColor?: boolean
}): Prompter {
  const input = options?.input ?? process.stdin
  const output = options?.output ?? process.stdout
  const isTty = Boolean((output as { isTTY?: boolean }).isTTY)
  const useColor = options?.useColor ?? (isTty && !process.env.NO_COLOR)
  const rl = createInterface({ input, output })

  const dim = (text: string): string => (useColor ? `\x1b[2m${text}\x1b[0m` : text)

  async function askText(promptOpts: TextPromptOptions): Promise<string> {
    const defaultVal = promptOpts.defaultValue ?? ''
    let hint = ''
    if (defaultVal) {
      hint = ` [${defaultVal}]`
    } else if (promptOpts.placeholder) {
      hint = ` ${dim(`(placeholder: ${promptOpts.placeholder}, press Enter to skip)`)}`
    }

    const answer = await rl.question(`? ${promptOpts.label}${hint}: `)
    const resolved = answer.trim() !== '' ? answer.trim() : defaultVal

    if (promptOpts.required && !resolved) {
      throw new CliError(`${promptOpts.label} is required.`)
    }

    return promptOpts.validate ? promptOpts.validate(resolved) : resolved
  }

  async function askChoice<T extends string>(promptOpts: ChoicePromptOptions<T>): Promise<T> {
    if (promptOpts.listStyle || promptOpts.descriptions) {
      output.write(`? ${promptOpts.label}:\n`)
      const maxChoiceLen = Math.max(0, ...promptOpts.choices.map((c) => c.length))
      promptOpts.choices.forEach((choice, idx) => {
        const num = String(idx + 1).padStart(2, ' ')
        const padded = choice.padEnd(maxChoiceLen, ' ')
        const desc = promptOpts.descriptions?.[choice]
        const isDefault = choice === promptOpts.defaultValue
        const suffix = desc
          ? ` ${dim(`— ${desc}${isDefault ? ' (default)' : ''}`)}`
          : isDefault
            ? ` ${dim('(default)')}`
            : ''
        output.write(`  ${num}) ${padded}${suffix}\n`)
      })
      const answer = await rl.question(
        `? Choose 1-${promptOpts.choices.length} or type [${promptOpts.defaultValue}]: `
      )
      return resolveChoiceSelection(answer, promptOpts)
    }

    const choiceList = promptOpts.choices.join('/')
    const answer = await rl.question(
      `? ${promptOpts.label} (${choiceList}) [${promptOpts.defaultValue}]: `
    )
    return resolveChoiceSelection(answer, promptOpts)
  }

  return {
    askText,
    askChoice,
    close: () => rl.close()
  }
}

export function createStaticPrompter(
  answers: Record<string, string> = {}
): Prompter {
  return {
    askText: async (promptOpts) => {
      const provided = answers[promptOpts.label]
      const resolved =
        provided !== undefined && provided.trim() !== ''
          ? provided.trim()
          : (promptOpts.defaultValue ?? '')
      if (promptOpts.required && !resolved) {
        throw new CliError(`${promptOpts.label} is required.`)
      }
      return promptOpts.validate ? promptOpts.validate(resolved) : resolved
    },
    askChoice: async <T extends string>(promptOpts: ChoicePromptOptions<T>): Promise<T> => {
      const provided = answers[promptOpts.label]
      return resolveChoiceSelection(provided, promptOpts)
    },
    close: () => {}
  }
}

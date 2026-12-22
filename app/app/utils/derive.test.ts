import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { domain } from '../domain/index.ts'
import { deriveClaims, deriveEntities, deriveSummary, extractReadable, isJunkItem, isUnambiguousMerge, isWriter, levenshtein, mineNames, normLabel, splitSentences, tagTopics, topicRelations } from './derive.ts'

describe('derive', () => {
  it('filters junk items', () => {
    assert.equal(isJunkItem('v1.0.0', 'content'), true)
    assert.equal(isJunkItem('description', ''), true)
    assert.equal(isJunkItem('Introducing agentic video understanding with Gemini', 'Google launches...'), false)
  })

  it('extracts readable text preferring article scope', () => {
    let html = `<html><body><nav>Menu home about</nav><article><p>${'Long meaningful paragraph about model releases and benchmarks. '.repeat(20)}</p></article><footer>copyright</footer></body></html>`
    let out = extractReadable(html)
    assert.equal(out.status, 'ok')
    assert.equal(out.text.includes('model releases'), true)
    assert.equal(out.text.includes('Menu'), false)
  })

  it('returns empty when nothing substantial', () => {
    assert.equal(extractReadable('<html><body><p>Hi.</p></body></html>').status, 'empty')
  })

  it('derives summary and claims with stances', () => {
    let text =
      'Anthropic announced Claude Opus 5 with 40% better scores on SWE-bench Verified. ' +
      'The new model will power long-running agents later this year. ' +
      'We believe safety evaluations should improve across the industry.'
    assert.equal(deriveSummary(text).length > 0, true)
    let claims = deriveClaims(text)
    assert.equal(claims.length > 0, true)
    assert.equal(claims[0].text.includes('40%'), true)
    assert.equal(claims.some((c) => c.stance === 'prediction'), true)
  })

  it('splits sentences sanely', () => {
    assert.equal(
      splitSentences('Hello world. This is a much longer second test sentence with plenty of words! Short.').length,
      1,
    )
    assert.equal(
      splitSentences(
        'The laboratory announced a brand new reasoning model with open weights today. Independent evals confirm the benchmark gains across coding tasks.',
      ).length,
      2,
    )
  })

  it('normalizes tag identity', () => {
    assert.equal(normLabel('  AI   Agents '), 'ai agents')
  })

  it('derives broader and narrower from containment', () => {
    let names = ['Solar', 'Solar Panel', 'Wind']
    assert.equal(topicRelations('Solar Panel', names).broader.includes('Solar'), true)
    assert.equal(topicRelations('Solar', names).narrower.includes('Solar Panel'), true)
  })

  it('finds repeated names that no vocabulary lists', () => {
    let text = 'This week Harbor Bridge reopened. Crews say Harbor Bridge will carry trams. Traffic avoided Harbor Bridge in May.'
    assert.equal(deriveEntities(text).some((e) => e.label === 'Harbor Bridge'), true)
  })

  it('mines single names, acronyms and full names, not sentence openers', () => {
    let text =
      'Yesterday the team met. Officials at NASA said Artemis would launch soon, and that Artemis had passed review. ' +
      'Marie Curie shared the prize. Critics praised Curie. Scientists cheered. Scientists agreed with NASA, and I’m told NASA’s Artemis is ready.'
    let labels = deriveEntities(text).map((e) => e.label)
    assert.equal(JSON.stringify(labels.sort()), JSON.stringify(['Artemis', 'Marie Curie', 'NASA']))
  })

  it('ignores Title Case headings and page furniture', () => {
    let text = 'Copy Link Share Article Now\nCopy Link Share Article Now\nCopy Link Share Article Now'
    assert.equal(deriveEntities(text).length, 0)
    assert.equal(deriveClaims('Subscribe to our newsletter for the first 20% of launch announcements today.').length, 0)
  })

  it('leaves an article without a topic rather than inventing one', () => {
    assert.equal(tagTopics('Zebra', '', 'nowhere').length, domain.vocabulary.defaultTopic ? 1 : 0)
  })

  it('merges only unambiguous near-duplicates', () => {
    assert.equal(levenshtein('kitten', 'sitting'), 3)
    assert.equal(isUnambiguousMerge('Tensor Cores', 'Tensor Core'), true)
  })
})

describe('names in other languages', () => {
  let names = (text: string) => [...mineNames(text).keys()].sort()

  it('drops the article or preposition that opens a sentence', () => {
    assert.deepEqual(names('El Puerto de Vigo compra barcos. Dijo el director que el Puerto de Vigo crece. Según María Castro, es bueno. Lo confirma ahora también en la radio María Castro.'), ['María Castro', 'Puerto de Vigo'])
    assert.deepEqual(names('El Salvador vota hoy. Muchos en El Salvador esperan cambios.'), ['El Salvador'])
  })

  it('leaves out ordinary German nouns', () => {
    let text = 'Die Batterie von Siemens hält lange. Siemens liefert die Batterie im Sommer. Die Stadt zahlt, und die Stadt freut sich auf die Batterie. Nach Angaben von Angela Brandt ist die Batterie gut. Der Preis ist hoch, sagt Angela Brandt. Mehr will Siemens nicht sagen.'
    assert.deepEqual(names(text), ['Angela Brandt', 'Siemens'])
  })

  it('reads Cyrillic names and splits sentences in Russian and Japanese', () => {
    assert.deepEqual(names('Новый паром для города купила Анна Иванова. Вчера вечером на пристани Анна Иванова рассказала об этом.'), ['Анна Иванова'])
    assert.equal(splitSentences('東京港は電気フェリーを二隻購入した。東京港によると三月に到着する。').length, 2)
    assert.equal(splitSentences('Компания купила два больших парома в этом году. Первые паромы придут в марте следующего года.').length, 2)
  })
})

describe('writers', () => {
  it('knows a byline, a bio and an author tag from a subject', () => {
    assert.equal(isWriter('Ana Ruiz', 'Boats are here.\n\nAna Ruiz is a senior reporter at the Log.'), true)
    assert.equal(isWriter('De Chant', 'Boats are here.\n\nTim De Chant is a senior reporter at the Log.'), true)
    assert.equal(isWriter('Ana Ruiz', 'By Ana Ruiz\n\nBoats are here.'), true)
    assert.equal(isWriter('Ana Ruiz', 'Boats are here.', 'Ana Ruiz'), true)
    assert.equal(isWriter('Ana Ruiz', 'Ana Ruiz is the mayor. She welcomed the boats.'), false)
  })
})

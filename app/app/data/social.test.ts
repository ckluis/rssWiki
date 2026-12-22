// Theme 9 — feed-parser unit tests on fixture XML verbatim-copied from live
// fetches (2026-09-09): one YouTube channel-RSS entry (Matt Wolfe feed,
// HTTP 200) and one subreddit .rss entry (r/artificial, HTTP 200), plus a
// regression case for the pre-existing "summary = tag name" bug (fixed
// alongside: pick() returned group 1, the tag name, for description/content
// captures — 72 corpus rows carry literal summary "description").
import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { parseFeed } from './ingest.ts'

// Verbatim <entry> from https://www.youtube.com/feeds/videos.xml?channel_id=UChpleBmo18P08aKCIgti38g
const YT_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
<entry>
  <id>yt:video:LJ2YeWQ_uJE</id>
  <yt:videoId>LJ2YeWQ_uJE</yt:videoId>
  <yt:channelId>UChpleBmo18P08aKCIgti38g</yt:channelId>
  <title>3 Big ChatGPT Updates You Need to Know</title>
  <link rel="alternate" href="https://www.youtube.com/shorts/LJ2YeWQ_uJE"/>
  <author>
   <name>Matt Wolfe</name>
   <uri>https://www.youtube.com/channel/UChpleBmo18P08aKCIgti38g</uri>
  </author>
  <published>2026-09-08T15:55:26+00:00</published>
  <updated>2026-09-08T22:26:45+00:00</updated>
  <media:group>
   <media:title>3 Big ChatGPT Updates You Need to Know</media:title>
   <media:content url="https://www.youtube.com/v/LJ2YeWQ_uJE?version=3" type="application/x-shockwave-flash" width="640" height="390"/>
   <media:thumbnail url="https://i1.ytimg.com/vi/LJ2YeWQ_uJE/hqdefault.jpg" width="480" height="360"/>
   <media:description>ChatGPT just got 3 seriously useful upgrades. You can now automate tasks from Gmail and Slack.</media:description>
  </media:group>
 </entry>
</feed>`

// Verbatim <entry> from https://www.reddit.com/r/artificial/new/.rss
const REDDIT_FEED = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><author><name>/u/User89022</name><uri>https://www.reddit.com/user/User89022</uri></author><category term="artificial" label="r/artificial"/><content type="html">&lt;!-- SC_OFF --&gt;&lt;div class=&quot;md&quot;&gt;&lt;p&gt;Hey there, I am really interested in AI. More specifically how they work, and how to build them.&lt;/p&gt; &lt;/div&gt;&lt;!-- SC_ON --&gt;</content><id>t3_1wawpxh</id><link href="https://www.reddit.com/r/artificial/comments/1wawpxh/interested_in_ai/" /><updated>2026-09-08T18:29:20+00:00</updated><published>2026-09-08T18:29:20+00:00</published><title>Interested in AI and how to build them</title></entry></feed>`

const RSS_ITEM = `<rss><channel><item><title>Anthropic launches new agent harness for long running coding tasks</title><link>https://www.anthropic.com/news/agent-harness</link><pubDate>Mon, 08 Sep 2026 12:00:00 GMT</pubDate><description><![CDATA[The new harness keeps agents on track across multi-hour coding sessions with checkpoints.]]></description></item></channel></rss>`

describe('theme 9 social feeds', () => {
  it('parses a YouTube channel-RSS entry (url, date, media:description summary)', () => {
    let items = parseFeed(YT_FEED)
    assert.equal(items.length, 1)
    assert.equal(items[0].title, '3 Big ChatGPT Updates You Need to Know')
    assert.equal(items[0].url, 'https://www.youtube.com/shorts/LJ2YeWQ_uJE')
    assert.equal(items[0].published, Date.parse('2026-09-08T15:55:26+00:00'))
    assert.equal(items[0].summary.startsWith('ChatGPT just got 3 seriously useful upgrades'), true)
  })

  it('parses a subreddit .rss entry (url, date, content summary — not the tag name)', () => {
    let items = parseFeed(REDDIT_FEED)
    assert.equal(items.length, 1)
    assert.equal(items[0].title, 'Interested in AI and how to build them')
    assert.equal(items[0].url, 'https://www.reddit.com/r/artificial/comments/1wawpxh/interested_in_ai/')
    assert.equal(items[0].published, Date.parse('2026-09-08T18:29:20+00:00'))
    assert.equal(items[0].summary.includes('interested in AI'), true)
    assert.equal(['content', 'summary'].includes(items[0].summary), false)
  })

  it('parses classic RSS item descriptions as inner text, not "description"', () => {
    let items = parseFeed(RSS_ITEM)
    assert.equal(items.length, 1)
    assert.equal(items[0].summary.startsWith('The new harness keeps agents on track'), true)
  })
})

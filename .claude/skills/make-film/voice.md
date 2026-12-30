# Lines that sound right

The voice reads what you write, so write the way people speak.

## Writing
- One thought for each line. Short main clauses, concrete nouns, active verbs.
- Say what happens, not how great it is: "Antwort mit Fundstelle.", not "Finden Sie Antworten mühelos und in Sekunden."
- No words that every product uses: nahtlos, mühelos, revolutionär, innovativ, ganzheitlich, auf dem nächsten Level, smart, seamless, effortless, game-changing, unlock.
- No question that the film does not answer. No exclamation marks. No lists of three out of habit.
- 2.6 words a second in German, 2.7 in English.

## The word that carries the picture
A cue names the word that starts a movement: `l4` is the start of a line, `l4:sieben` that word, `l4:das#2` its second use. Put the word that matters at the start or the end of a line, there it is easiest to see and to hear.

## When the voice says a word wrong
`npx studio voice <film>` names every word that this voice is often heard wrong with, together with a spelling that sounds better and the command that writes it. Take that over and record again.

With the ear of the studio it also listens to every recording. If a word is hard to understand, the voice speaks the line five times more and the clearest recording stays. What is still unclear then is marked HARD TO UNDERSTAND, with what the ear hears instead, and check 6 keeps naming it. Try in this order, and record again after each: the command with the comma, another spelling in `say`, other words in `text`. Write in `say` how the word sounds, never another word: the ear believes it. A name can stay if it sounds like what the ear has written. After three rounds stop and tell the person which words are left.
The ear finds about one bad word in three, and it says nothing about how a sentence feels. So a line that it does not name still wants a person to listen.
`npx studio doctor` says whether the ear is there. If not, offer it once: `npx studio setup --ears` loads 250 MB, and it needs a yes from the person.

For everything else read the sounds behind "read as". Leave `text` as it is, that is what people read. Write the spelling for the voice into `say`, with **the same number of words**, because each word has its second. Join with "-" what belongs together. A dash "–" that stands alone is not spoken and makes a pause of about 0.2 s.

| In the text | In `say` | Why |
|---|---|---|
| KI-Suche | Ka-Ih-Suche | letters are read as a word in a short line |
| 49,90 Euro | 49-Euro 90 | still two words |
| durchsuchbar | durrch-suchbar | "durch" without stress gets lost |
| E-Mails. (alone in a line) | Imehls. | a very short line swallows the first sound |
| Wartungsvertrag Halle 3 | Wartungsvertrag, Halle 3 | a comma makes a short pause, and "Halle" does not sound like "alle" any more |

`speed` 0.92 makes one line calmer, below 0.85 it starts to drag. You cannot hear the result: say to the person which spellings you have changed and ask them to listen to these lines.

## The label
The voice is made by a computer. Films that show or say this to the public need a visible note, for example "Stimme mit KI erzeugt", as a footnote in the last scene, and the label of the platform. This is a hint, not legal advice.

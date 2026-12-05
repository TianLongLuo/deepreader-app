"""Policy regressions for building the offline index; no network or third-party test runner."""
import unittest
from word_parts_index import inflection, select_edge

class FormEvidence(unittest.TestCase):
    def test_related_extra_senses_and_distinct_inflections_of_same_lemma(self):
        self.assertEqual(inflection("constructing", ["verb","noun"], ["present participle and gerund of construct", "An act of construction."]), "construct")
        self.assertEqual(inflection("studies", ["verb","noun"], ["plural of study","An academic field of study concerning the given subject.","third-person singular simple present indicative of study"]), "study")

    def test_no_competing_lexemes_or_irregular_homographs(self):
        for w, p, d in [
            ("axes",["noun"],["plural of axe","plural of axis"]),
            ("saw",["noun","verb"],["A cutting tool.","simple past of see"]),
            ("meanings",["noun"],["Things which are meant."]),
            ("utter",["verb"],["comparative form of out: more out"]),
            ("flies",["noun","verb"],["plural of fly","(dialectal) plural of flie"]),
            ("ragged",["name","verb"],["simple past and past participle of rag"]),
        ]:
            with self.subTest(w=w):
                self.assertIsNone(inflection(w,p,d))

    def test_productive_affix_requires_matching_pos_spelling_and_lexical_evidence(self):
        def select(target, base, bpos, tpos, affix, side, glosses):
            pos = {"J":"adj","N":"noun","V":"verb","R":"adv"}
            return select_edge(target,base,bpos,tpos,affix,side,
                               [pos[bpos]], [pos[tpos]], glosses, reviewed=False)
        self.assertTrue(select("irreversibly","irreversible","J","R","ly","suffix",["In an irreversible manner."]))
        self.assertTrue(select("joblessness","jobless","J","N","ness","suffix",["The state of being jobless."]))
        self.assertTrue(select("contributor","contribute","V","N","or","suffix",["One who contributes."]))
        self.assertTrue(select("childlike","child","N","J","like","suffix",["Resembling a child in manner or character."]))
        self.assertTrue(select("reusability","reusable","J","N","ity","suffix",["The quality of being reusable."]))
        self.assertTrue(select("microstructure","structure","N","N","micro","prefix",["A very small structure."]))
        for args in [
            ("only","one","J","R","ly","suffix",["Exclusively."]),
            ("hardly","hard","J","R","ly","suffix",["Scarcely."]),
            ("understand","stand","V","V","under","prefix",["To comprehend."]),
            ("brother","broth","V","N","er","suffix",["A male sibling."]),
            ("release","lease","V","V","re","prefix",["To let go."]),
            ("irreversibly","irreversible","N","R","ly","suffix",["In an irreversible manner."]),
        ]:
            with self.subTest(target=args[0]):
                self.assertFalse(select(*args))
if __name__ == '__main__':
    unittest.main()

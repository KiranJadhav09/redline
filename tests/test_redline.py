from fde_filing_redline.redline import change_scores, compare, sentences

A = "We depend on a small number of suppliers for key parts. Our systems may be attacked by criminals. "
B = "Changes in interest rates could raise our borrowing costs. Demand in Asia may weaken next year. "


def test_identical_text_has_no_change():
    r = compare(A + B, A + B)
    assert r["share"] == 0 and r["removed"] == []
    s = change_scores(A + B, A + B)
    assert s["redline"] == 0 and abs(s["cosine"]) < 1e-9 and s["jaccard"] == 0


def test_unrelated_text_is_all_new():
    r = compare(A, B)
    assert r["share"] == 1 and change_scores(A, B)["redline"] == 1 and len(r["removed"]) == 2


def test_moving_a_paragraph_is_not_a_change():
    assert compare(A + B, B + A)["share"] == 0


def test_added_sentence_is_new_and_only_that():
    r = compare(A, A + "A new export licence rule now blocks sales of advanced chips to China.")
    assert [k for k, *_ in r["labels"]] == ["same", "same", "new"]


def test_rewording_is_edited_and_keeps_the_old_sentence():
    r = compare(A, A.replace("a small number of suppliers", "a single supplier"))
    kind, _, old = r["labels"][0]
    assert kind == "edited" and "small number" in old


def test_abbreviations_do_not_split_sentences():
    assert len(sentences("We sell to the U.S. Government every year. It may cut spending.")) == 2


def test_changing_one_word_marks_one_word():
    r = change_scores(A + B, (A + B).replace("criminals", "hackers"))
    assert round(r["redline"] * r["words"]) == 1


def test_a_new_year_in_the_text_is_not_a_change():
    assert change_scores(A + "In 2021 sales fell a lot.", A + "In 2022 sales fell a lot.")["redline"] == 0

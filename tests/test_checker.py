from fde_filing_redline.agents import check, numbers
from fde_filing_redline.rag import tokens

SEEN = {
    "AAA-1": {"company": "Aaa", "text": "Sales fell because the Company’s stores were closed for 9 weeks."}
}


def answer(text, quote="the Company's stores were closed", source="AAA-1"):
    return {"claims": [{"text": text, "quotes": [{"id": source, "quote": quote}]}]}


def test_exact_quote_passes_even_with_different_apostrophes():
    assert check(answer("Stores closed."), SEEN, "") == []


def test_altered_quote_unknown_passage_and_short_quote_fail():
    assert check(answer("Stores closed.", "the Company's stores were open"), SEEN, "")
    assert check(answer("Stores closed.", source="AAA-9"), SEEN, "")
    assert check(answer("Stores closed.", "stores"), SEEN, "")


def test_number_that_no_tool_gave_fails():
    assert check(answer("Stores closed for 12 weeks."), SEEN, SEEN["AAA-1"]["text"])
    assert not check(answer("Stores closed for 9 weeks."), SEEN, SEEN["AAA-1"]["text"])


def test_claim_with_no_evidence_fails():
    assert check({"claims": [{"text": "Sales will rise.", "quotes": []}]}, SEEN, "")
    assert check({"claims": []}, SEEN, "")


def test_numbers_and_tokens():
    assert numbers("fell 1,250.5 to -3%") == {1250.5, 3.0}
    assert tokens("The Company's new Tariffs and business") == ["tariff", "business"]

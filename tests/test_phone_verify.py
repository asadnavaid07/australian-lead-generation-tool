import pytest
from app.verify.phone_verify import verify_phone_number, count_distinct_phone_sources, is_au_mobile


def test_australian_mobile_phone():
    is_valid, norm, p_type = verify_phone_number("0412 345 678")
    assert is_valid is True
    assert norm == "+61412345678"
    assert p_type == "mobile"
    assert is_au_mobile(norm) is True
    assert is_au_mobile("0412 345 678") is True
    assert is_au_mobile("+61 412 345 678") is True


def test_australian_landline_not_mobile():
    is_valid, norm, p_type = verify_phone_number("(02) 9894 9623")
    assert is_valid is True
    assert norm == "+61298949623"
    assert p_type == "landline"
    assert is_au_mobile(norm) is False


def test_australian_landline_phone():
    is_valid, norm, p_type = verify_phone_number("(02) 9894 9623")
    assert is_valid is True
    assert norm == "+61298949623"
    assert p_type == "landline"


def test_australian_toll_free_phone():
    is_valid, norm, p_type = verify_phone_number("1800 123 456")
    assert is_valid is True
    assert norm == "+611800123456"
    assert p_type == "toll_free"


def test_invalid_phone():
    is_valid, norm, p_type = verify_phone_number("12345")
    assert is_valid is False
    assert norm is None


def test_count_distinct_phone_sources():
    ev1 = [
        {"field": "phone", "source_name": "osm_overpass"},
        {"field": "phone", "source_name": "website_crawler"},
        {"field": "email_published", "source_name": "website_crawler"},
    ]
    assert count_distinct_phone_sources(ev1) == 2

    ev2 = [
        {"field": "phone", "source_name": "osm_overpass"},
        {"field": "phone", "source_name": "osm_overpass"},
    ]
    assert count_distinct_phone_sources(ev2) == 1

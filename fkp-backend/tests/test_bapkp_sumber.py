import pytest
from app.services.bapkp_service import parse_sumber_dari_catatan


@pytest.mark.parametrize("catatan,hasil", [
    ("Sumber: internal. ok", "internal"),
    ("sumber: PELANGGAN. x", "pelanggan"),
    ("Sumber: None. x", None),
    ("Sumber: vendor. x", None),
    ("", None),
    (None, None),
])
def test_parse_sumber_dari_catatan(catatan, hasil):
    assert parse_sumber_dari_catatan(catatan) == hasil
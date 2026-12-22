from app.models import AuthToken, User


def test_user_kolom_baru():
    cols = User.__table__.c
    assert cols.email_verified_at.nullable and cols.password_changed_at.nullable
    assert any(i.name == "uq_users_email_lower" and i.unique for i in User.__table__.indexes)


def test_auth_token_struktur():
    t = AuthToken.__table__
    fk = next(iter(t.c.user_id.foreign_keys))
    assert fk.ondelete == "CASCADE" and fk.target_fullname == "users.id"
    assert any(i.name == "ix_auth_tokens_token_hash" and i.unique for i in t.indexes)
    assert not t.c.expires_at.nullable and t.c.used_at.nullable
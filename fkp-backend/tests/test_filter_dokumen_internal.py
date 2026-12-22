import uuid
import pytest
from app.models.fkp import FkpComplaint, FkpDocument, TipeDokumen
from app.services.fkp_service import _filter_internal_documents


def _doc(tipe):
    return FkpDocument(fkp_id=uuid.uuid4(), tipe_dokumen=tipe, url_file="/x.pdf", dibuat_oleh=uuid.uuid4())


@pytest.mark.parametrize("role,terlihat", [
    ("outlet", False), ("distributor", False), ("sc_spv", False), ("apsm", False),
    ("qc", True), ("admin_ho", True), ("rsm", True), ("direktur", True), ("superadmin", True),
])
def test_ba_pemeriksaan_hanya_untuk_role_internal(role, terlihat):
    fkp = FkpComplaint()
    fkp.attachments = []
    fkp.documents = [_doc(TipeDokumen.BA_PEMERIKSAAN), _doc("invoice_potong_tagihan")]
    _filter_internal_documents(fkp, role)
    tipe = [d.tipe_dokumen for d in fkp.documents]
    assert (TipeDokumen.BA_PEMERIKSAAN in tipe) is terlihat
    assert "invoice_potong_tagihan" in tipe
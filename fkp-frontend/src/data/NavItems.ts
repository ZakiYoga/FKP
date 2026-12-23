import { NavItem } from "@/types/navItems";
import { Bell, Building2, ClipboardList, FileText, FilePen, GitBranch, Inbox, LayoutDashboard, MapPin, MessageSquareQuote, Package, PackageCheck, Route, Settings, Store, Truck, Users, Microscope, } from "lucide-react";
import { ROLE_PENANGAN_PCS } from "@/constants/fkpPcs";
import { LAB_QC_VIEW_ROLES } from "@/constants/labQc";

export const NAV_ITEMS: NavItem[] = [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'FKP', href: '/fkp', icon: FileText },
    {
        label: 'Outlet', href: '/outlets', icon: Store,
        roles: ['superadmin', 'admin_ho', 'apsm', 'sc_spv', 'distributor']
    },
    {
        label: 'Distributor', href: '/distributors', icon: Building2,
        roles: ['superadmin', 'admin_ho', 'apsm', 'sc_spv', 'rsm', 'direktur', 'qc']
    },
    {
        label: 'Area', href: '/areas', icon: MapPin,
        roles: ['superadmin', 'admin_ho', 'rsm', 'direktur']
    },
    {
        label: 'Produk', href: '/products', icon: Package,
        roles: ['superadmin', 'admin_ho', 'qc']
    },
    {
        label: 'Hierarki Tim', href: '/hierarchy', icon: GitBranch,
        roles: ['superadmin', 'admin_ho', 'rsm', 'direktur']
    },
    {
        label: 'Lab QC', href: '/investigasi-qc', icon: Microscope,
        roles: LAB_QC_VIEW_ROLES
    },
    {
        label: 'Sample Masuk', href: '/sample-masuk', icon: Inbox,
        roles: ['warehouse', 'qc', 'admin_ho', 'superadmin']
    },
    {
        label: 'Surat Jalan', href: '/surat-jalan', icon: Truck,
        roles: ['warehouse', 'admin_ho', 'rsm', 'direktur', 'superadmin']
    },
    {
        label: 'Pengguna', href: '/users', icon: Users,
        roles: ['superadmin']
    },
    {
        label: 'Registrasi Outlet', href: '/outlet-registrations', icon: ClipboardList,
        roles: ['superadmin', 'admin_ho', 'apsm', 'sc_spv', 'distributor']
    },
    {
        label: 'Testimoni', href: '/testimoni', icon: MessageSquareQuote,
        roles: ['distributor', 'outlet', 'sc_spv']
    },
    {
        label: 'Penerbitan FKP', href: '/penerbitan-fkp', icon: FilePen,
        roles: ['superadmin', 'admin_ho', 'apsm', 'sc_spv', 'distributor']
    },
    {
        label: 'FKP Pcs', href: '/apsm/fkp-pcs', icon: PackageCheck,
        roles: ROLE_PENANGAN_PCS
    },
    {
        label: 'Buat BA', href: '/buat-berita-acara', icon: FilePen,
        roles: ['admin_ho', 'superadmin', 'qc', 'rsm', 'direktur']
    },
    {
        label: 'Notifikasi', href: '/notifications', icon: Bell
    },
]
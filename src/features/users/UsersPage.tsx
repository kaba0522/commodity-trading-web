import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import {
  EmptyState,
  Field,
  FilterTag,
  Modal,
  Pagination,
  usePagination,
} from "../../components/common/controls";
import {
  SortableHeaderButton,
  useSortableRows,
} from "../../components/common/sorting";
import { STATUS_CLS } from "../../data/constants";
import { useAdmin } from "../../store/AdminContext";
import type { UserRecord } from "../../types";

const PAGE_SIZE = 10;

const FILTERS = [
  { key: "all", label: "All users" },
  { key: "Active", label: "Active" },
  { key: "Suspended", label: "Suspended" },
  { key: "Pending", label: "Pending" },
];

type UserSortKey = "firm" | "owner" | "phone" | "role" | "status" | "invitedBy";

export function UsersPage() {
  const admin = useAdmin();
  const { inviteModalOpen, closeInviteModal } = useOutletContext<{
    inviteModalOpen: boolean;
    closeInviteModal: () => void;
  }>();
  const {
    users,
    userFilter,
    setUserFilter,
    setUserStatus,
    updateUser,
    usersLoading,
    usersError,
    refreshUsers,
    invites,
    refreshInvites,
    inviteePhone,
    setInviteePhone,
    inviteeFirm,
    setInviteeFirm,
    inviteBuyer,
    toggleInviteBuyer,
    inviteSeller,
    toggleInviteSeller,
    inviteError,
    sendInvite,
    searchQuery,
    liveMode,
  } = admin;
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [userToSuspend, setUserToSuspend] = useState<UserRecord | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusSaving, setStatusSaving] = useState(false);
  const [userSearch, setUserSearch] = useState("");

  // Live backend: users come from the directory and pending users from invites.
  useEffect(() => {
    if (!liveMode) return;
    void refreshUsers();
    void refreshInvites();
  }, [liveMode, refreshUsers, refreshInvites]);

  const roster = useMemo<UserRecord[]>(() => {
    const pending = invites.map<UserRecord>((invite, index) => {
      const role = /seller/i.test(invite.meta)
        ? "Seller"
        : /buyer/i.test(invite.meta)
          ? "Buyer"
          : null;
      const invited = invite.meta.replace(/^[^·]*·\s*/, "");
      return {
        id: -(index + 1),
        firm: invite.firm || "—",
        owner: "Invite pending",
        phone: invite.phone || "—",
        modes: role ? [role] : [],
        status: "Pending",
        invitedBy: "—",
        lastActive: invited || "—",
        paymentTerms: "—",
      };
    });
    return [...users, ...pending];
  }, [users, invites]);

  const filtered = useMemo(() => {
    const globalQuery = searchQuery.trim().toLowerCase();
    const localQuery = userSearch.trim().toLowerCase();
    return roster
      .filter((u) => userFilter === "all" || u.status === userFilter)
      .filter(
        (u) =>
          !globalQuery ||
          u.firm.toLowerCase().includes(globalQuery) ||
          u.phone.replace(/\s/g, "").includes(globalQuery.replace(/\s/g, "")) ||
          u.owner.toLowerCase().includes(globalQuery),
      )
      .filter(
        (u) =>
          !localQuery ||
          [
            u.firm,
            u.owner,
            u.phone,
            u.modes.join(" "),
            u.status,
            u.invitedBy,
          ].some((value) => value.toLowerCase().includes(localQuery)),
      );
  }, [roster, userFilter, searchQuery, userSearch]);

  const {
    sortedRows: sortedUsers,
    sortKey,
    sortDirection,
    toggleSort,
  } = useSortableRows<UserRecord, UserSortKey>(filtered, "firm", (user, key) =>
    key === "role" ? user.modes.join(", ") : user[key],
  );

  // The roster is fetched whole, so pagination is client-side. The page
  // resets whenever the filter, search, or sort changes.
  const {
    page: currentPage,
    setPage: setUserPage,
    totalPages,
    pageItems: pageRows,
  } = usePagination(
    sortedUsers,
    PAGE_SIZE,
    `${userFilter}|${searchQuery}|${userSearch}|${sortKey}|${sortDirection}`,
  );

  const sortableHeader = (label: string, key: UserSortKey) => {
    const active = sortKey === key;
    return (
      <th
        scope="col"
        aria-sort={
          active
            ? sortDirection === "asc"
              ? "ascending"
              : "descending"
            : "none"
        }
      >
        <SortableHeaderButton
          label={label}
          sortKey={key}
          activeSortKey={sortKey}
          direction={sortDirection}
          onSort={toggleSort}
        />
      </th>
    );
  };

  const submitInvite = async () => {
    if (await sendInvite()) closeInviteModal();
  };

  const submitUserStatus = async () => {
    if (!userToSuspend || statusSaving) return;
    setStatusSaving(true);
    const status = userToSuspend.status === "Suspended" ? "active" : "suspended";
    try {
      if (await setUserStatus(userToSuspend.id, status, statusReason)) {
        setUserFilter("all");
        setUserToSuspend(null);
        setStatusReason("");
      }
    } finally {
      setStatusSaving(false);
    }
  };

  const saveUserEdit = () => {
    if (!editingUser) return;
    const firm = editingUser.firm === "—" ? "" : editingUser.firm.trim();
    const owner = editingUser.owner === "—" ? "" : editingUser.owner.trim();
    if (!firm || !owner) {
      setEditError("Firm name and owner name are required.");
      return;
    }
    if (
      updateUser(editingUser.id, {
        firm,
        owner,
        modes: editingUser.modes,
        paymentTerms: editingUser.paymentTerms,
      })
    ) {
      setEditingUser(null);
      setEditError(null);
    }
  };

  return (
    <div className="users-split">
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            gap: 6,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          {FILTERS.map((f) => (
            <FilterTag
              key={f.key}
              label={f.label}
              active={userFilter === f.key}
              onClick={() => setUserFilter(f.key)}
            />
          ))}
          <input
            className="input"
            type="search"
            placeholder="Search users"
            aria-label="Search users"
            value={userSearch}
            onChange={(event) => setUserSearch(event.target.value)}
            style={{ height: 34, width: 220, fontSize: 12.5 }}
          />
          <span
            className="text-muted"
            style={{ marginLeft: "auto", fontSize: 12 }}
          >
            {filtered.length} {filtered.length === 1 ? "user" : "users"}
            {totalPages > 1 ? ` · page ${currentPage} of ${totalPages}` : ""}
          </span>
        </div>
        {usersError ? (
          <div className="field-error" role="alert">
            {usersError}
          </div>
        ) : null}
        <div className="panel">
          <div className="table-scroll">
            <table className="users-table">
              <colgroup>
                <col style={{ width: "18%" }} />
                <col style={{ width: "16%" }} />
                <col style={{ width: "13%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "13%" }} />
                <col style={{ width: "16%" }} />
              </colgroup>
              <thead>
                <tr>
                  {sortableHeader("FIRM NAME", "firm")}
                  {sortableHeader("OWNER NAME", "owner")}
                  {sortableHeader("PHONE", "phone")}
                  {sortableHeader("ROLE", "role")}
                  {sortableHeader("STATUS", "status")}
                  {sortableHeader("INVITED BY", "invitedBy")}
                  <th scope="col" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {usersLoading ? (
                  <tr>
                    <td colSpan={7} className="text-muted">
                      Loading users…
                    </td>
                  </tr>
                ) : null}
                {pageRows.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600 }}>{u.firm}</td>
                    <td style={{ fontWeight: 500 }}>{u.owner}</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {u.phone}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {u.modes.map((m) => (
                          <span
                            key={m}
                            className={`tag ${m === "Seller" ? "tag-accent" : "tag-accent-2"}`}
                            style={{ fontSize: 10, padding: "2px 8px" }}
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`tag ${STATUS_CLS[u.status] ?? "tag-neutral"}`}
                        style={{ fontSize: 10, padding: "2px 8px" }}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="text-muted">{u.invitedBy}</td>
                    <td>
                      <div
                        style={{
                          display: "flex",
                          gap: 5,
                          justifyContent: "flex-end",
                        }}
                      >
                        <button
                          className="btn btn-primary"
                          onClick={() => {
                            setEditingUser(u);
                            setEditError(null);
                          }}
                          disabled={u.status === "Pending"}
                          title={
                            u.status === "Pending"
                              ? "Pending invites cannot be edited here."
                              : undefined
                          }
                          style={{
                            height: 28,
                            padding: "0 10px",
                            fontSize: 11.5,
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="btn btn-danger"
                          onClick={() => {
                            setUserToSuspend(u);
                            setStatusReason("");
                          }}
                          disabled={u.status === "Pending" || u.backendStatus === "deactivated"}
                          title={
                            u.status === "Pending"
                              ? "Pending invites cannot be changed here."
                              : u.backendStatus === "deactivated"
                                ? "Deleted accounts cannot be restored."
                                : undefined
                          }
                          style={{
                            height: 28,
                            padding: "0 10px",
                            fontSize: 11.5,
                          }}
                        >
                          {u.backendStatus === "deactivated"
                            ? "Deleted"
                            : u.status === "Suspended"
                              ? "Restore"
                              : "Suspend"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && !usersLoading ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState message="No users match these filters." />
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
        {totalPages > 1 ? (
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            total={filtered.length}
            pageSize={PAGE_SIZE}
            onPageChange={setUserPage}
            disabled={usersLoading}
          />
        ) : null}
      </div>

      {userToSuspend ? (
        <Modal
          title={userToSuspend.status === "Suspended" ? "Restore user access?" : "Suspend user?"}
          subtitle={`Confirm that you want to ${
            userToSuspend.status === "Suspended" ? "restore access for" : "suspend"
          } ${
            userToSuspend.firm !== "—"
              ? userToSuspend.firm
              : userToSuspend.owner !== "—"
                ? userToSuspend.owner
                : userToSuspend.phone
          }.`}
          onClose={() => {
            if (statusSaving) return;
            setUserToSuspend(null);
            setStatusReason("");
          }}
          onSave={() => { void submitUserStatus(); }}
          saveDisabled={statusSaving || (liveMode && statusReason.trim().length < 3)}
          saveLabel={statusSaving
            ? "Saving…"
            : userToSuspend.status === "Suspended"
              ? "Restore access"
              : "Suspend user"}
          saveClassName="btn btn-danger"
        >
          <Field label="Reason" required={liveMode}>
            <textarea
              className="input"
              value={statusReason}
              onChange={(event) => setStatusReason(event.target.value)}
              maxLength={500}
              rows={3}
              autoFocus
              placeholder="Enter the reason for this access change"
              required={liveMode}
            />
            {liveMode ? (
              <div className="text-muted" style={{ fontSize: 11 }}>
                Enter 3–500 characters after trimming spaces.
              </div>
            ) : null}
          </Field>
        </Modal>
      ) : null}

      {editingUser ? (
        <Modal
          title="Edit user"
          subtitle="Update profile details. The mobile number cannot be changed."
          onClose={() => {
            setEditingUser(null);
            setEditError(null);
          }}
          onSave={saveUserEdit}
          saveLabel="Save changes"
        >
          <div className="form-2col">
            <Field label="Owner name" required>
              <input
                className="input"
                value={editingUser.owner === "—" ? "" : editingUser.owner}
                onChange={(event) =>
                  setEditingUser({ ...editingUser, owner: event.target.value })
                }
                maxLength={100}
                autoFocus
                required
              />
            </Field>
            <Field label="Firm name" required>
              <input
                className="input"
                value={editingUser.firm === "—" ? "" : editingUser.firm}
                onChange={(event) =>
                  setEditingUser({ ...editingUser, firm: event.target.value })
                }
                maxLength={100}
                required
              />
            </Field>
            <Field label="Mobile number">
              <input className="input" value={editingUser.phone} disabled />
            </Field>
          </div>
          <Field label="Role">
            <div
              role="group"
              aria-label="Role"
              style={{ display: "flex", gap: 6 }}
            >
              {editingUser.modes.length > 0 ? (
                editingUser.modes.map((mode) => (
                  <span
                    key={mode}
                    className={`tag ${mode === "Seller" ? "tag-accent" : "tag-accent-2"}`}
                  >
                    {mode}
                  </span>
                ))
              ) : (
                <span className="text-muted">—</span>
              )}
            </div>
          </Field>
          {editError ? (
            <div className="field-error" role="alert">
              {editError}
            </div>
          ) : null}
        </Modal>
      ) : null}

      {inviteModalOpen ? (
        <Modal
          title="Invite a user"
          subtitle="Send an invite using the user's mobile number."
          onClose={closeInviteModal}
          onSave={() => {
            void submitInvite();
          }}
          saveLabel="Send invite"
        >
          <Field label="Mobile number" required>
            <div style={{ display: "flex", gap: 7 }}>
              <div
                className="input"
                style={{
                  width: 52,
                  flex: "none",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 0,
                }}
              >
                +91
              </div>
              <input
                className="input"
                placeholder="98xxx xxxxx"
                value={inviteePhone}
                onChange={(event) =>
                  setInviteePhone(
                    event.target.value.replace(/\D/g, "").slice(0, 10),
                  )
                }
                type="tel"
                inputMode="numeric"
                pattern="[6-9][0-9]{9}"
                minLength={10}
                maxLength={10}
                title="Enter a valid 10-digit mobile number."
                autoFocus
                required
              />
            </div>
          </Field>
          <Field label="Firm name" required>
            <input
              className="input"
              placeholder="Firm name"
              value={inviteeFirm}
              onChange={(event) => setInviteeFirm(event.target.value)}
              required
            />
          </Field>
          <Field label="Role" required>
            <div
              role="group"
              aria-label="Role"
              aria-required="true"
              style={{ display: "flex", gap: 6 }}
            >
              <button
                type="button"
                className={`tag ${inviteBuyer ? "tag-accent-2" : "tag-neutral"}`}
                onClick={toggleInviteBuyer}
                aria-pressed={inviteBuyer}
                style={{ cursor: "pointer", border: 0, font: "inherit" }}
              >
                Buyer
              </button>
              <button
                type="button"
                className={`tag ${inviteSeller ? "tag-accent" : "tag-neutral"}`}
                onClick={toggleInviteSeller}
                aria-pressed={inviteSeller}
                style={{ cursor: "pointer", border: 0, font: "inherit" }}
              >
                Seller
              </button>
            </div>
          </Field>
          {inviteError ? (
            <div className="field-error" role="alert">
              {inviteError}
            </div>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}

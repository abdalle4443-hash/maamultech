import { createFileRoute } from "@tanstack/react-router";
import { BookPlus, Package, Printer, Search, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  SampleNotice,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDaysISO, formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { round2 } from "@/lib/school";
import { update, useAppState } from "@/lib/store";
import {
  ASSET_CATEGORIES,
  ASSET_CONDITIONS,
  type AssetCategory,
  type AssetCondition,
} from "@/lib/types";

export const Route = createFileRoute("/_school/library")({
  head: () =>
    pageHead(
      "Assets / Library",
      "School library books, loans to students, and the asset register.",
    ),
  component: LibraryPage,
});

function LibraryPage() {
  const s = useAppState();
  const [book, setBook] = useState({ title: "", author: "", copies: "1" });
  const [loan, setLoan] = useState({
    bookId: "",
    studentId: "",
    dueOn: addDaysISO(todayISO(), 14),
  });
  const [bookQ, setBookQ] = useState("");
  const visibleBooks = s.books.filter((b) => {
    const term = bookQ.trim().toLowerCase();
    if (!term) return true;
    return b.title.toLowerCase().includes(term) || (b.author ?? "").toLowerCase().includes(term);
  });
  const today = todayISO();

  const onLoan = (bookId: string) =>
    s.loans.filter((l) => l.bookId === bookId && !l.returnedOn).length;

  function addBook(e: FormEvent) {
    e.preventDefault();
    const copies = Number(book.copies);
    if (!book.title.trim()) {
      toast.error("Enter a book title.");
      return;
    }
    if (!Number.isInteger(copies) || copies < 1) {
      toast.error("Copies must be a whole number, 1 or more.");
      return;
    }
    update((x) => ({
      ...x,
      books: [
        ...x.books,
        { id: uid(), title: book.title.trim(), author: book.author.trim(), copies },
      ],
    }));
    setBook({ title: "", author: "", copies: "1" });
    toast.success("Book added");
  }

  function lend(e: FormEvent) {
    e.preventDefault();
    const b = s.books.find((x) => x.id === loan.bookId);
    if (!b || !loan.studentId) {
      toast.error("Choose a book and a student.");
      return;
    }
    if (onLoan(b.id) >= b.copies) {
      toast.error(`All ${b.copies} copies of "${b.title}" are already lent out.`);
      return;
    }
    if (!loan.dueOn || loan.dueOn < today) {
      toast.error("Due date must be today or later.");
      return;
    }
    update((x) => ({
      ...x,
      loans: [
        ...x.loans,
        {
          id: uid(),
          bookId: b.id,
          studentId: loan.studentId,
          lentOn: today,
          dueOn: loan.dueOn,
          returnedOn: null,
        },
      ],
    }));
    setLoan({ ...loan, bookId: "", studentId: "" });
    toast.success("Book lent");
  }

  const open = s.loans.filter((l) => !l.returnedOn).sort((a, b) => a.dueOn.localeCompare(b.dueOn));

  return (
    <PageShell
      module="library"
      description="Books, how many copies are available, and who has borrowed them."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> Print
        </Button>
      }
    >
      <SampleNotice />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Add book</CardTitle>
          <form onSubmit={addBook} className="grid grid-cols-2 gap-3">
            <Field label="Title" required className="col-span-2">
              <Input
                className="h-10"
                value={book.title}
                onChange={(e) => setBook({ ...book, title: e.target.value })}
              />
            </Field>
            <Field label="Author">
              <Input
                className="h-10"
                value={book.author}
                onChange={(e) => setBook({ ...book, author: e.target.value })}
              />
            </Field>
            <Field label="Copies" required>
              <Input
                className="h-10"
                type="number"
                inputMode="numeric"
                min="1"
                value={book.copies}
                onChange={(e) => setBook({ ...book, copies: e.target.value })}
              />
            </Field>
            <Button type="submit" className="col-span-2 h-10">
              <BookPlus /> Add book
            </Button>
          </form>
        </Card>
        <Card>
          <CardTitle>Lend a book</CardTitle>
          {s.books.length === 0 || s.students.length === 0 ? (
            <EmptyState>Add books and students first.</EmptyState>
          ) : (
            <form onSubmit={lend} className="grid grid-cols-2 gap-3">
              <Field label="Book" required className="col-span-2">
                <NativeSelect
                  value={loan.bookId}
                  onChange={(e) => setLoan({ ...loan, bookId: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {s.books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.copies - onLoan(b.id)} available)
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Student" required>
                <NativeSelect
                  value={loan.studentId}
                  onChange={(e) => setLoan({ ...loan, studentId: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {s.students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Due date" required>
                <Input
                  className="h-10"
                  type="date"
                  value={loan.dueOn}
                  onChange={(e) => setLoan({ ...loan, dueOn: e.target.value })}
                />
              </Field>
              <Button type="submit" className="col-span-2 h-10">
                Lend book
              </Button>
            </form>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle>Books on loan ({open.length})</CardTitle>
        {open.length === 0 ? (
          <EmptyState>No books are lent out.</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Book</th>
                <th>Student</th>
                <th>Due</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {open.map((l) => (
                <tr key={l.id}>
                  <td className="font-semibold">
                    {s.books.find((b) => b.id === l.bookId)?.title ?? "—"}
                  </td>
                  <td>{s.students.find((st) => st.id === l.studentId)?.fullName ?? "—"}</td>
                  <td
                    className={`whitespace-nowrap ${l.dueOn < today ? "font-bold text-destructive" : ""}`}
                  >
                    {formatDate(l.dueOn)}
                    {l.dueOn < today && " · overdue"}
                  </td>
                  <td>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        update((x) => ({
                          ...x,
                          loans: x.loans.map((v) =>
                            v.id === l.id ? { ...v, returnedOn: today } : v,
                          ),
                        }))
                      }
                    >
                      Returned
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>

      <Card>
        <CardTitle>Books ({s.books.length})</CardTitle>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 pl-9"
            placeholder="Search book title or author"
            value={bookQ}
            onChange={(e) => setBookQ(e.target.value)}
          />
        </div>
        {visibleBooks.length === 0 ? (
          <EmptyState>
            {s.books.length === 0 ? "No books yet." : "No books match your search."}
          </EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Title</th>
                <th className="hidden sm:table-cell">Author</th>
                <th className="text-right">Copies</th>
                <th className="text-right">Available</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleBooks.map((b) => (
                <tr key={b.id}>
                  <td className="font-semibold">{b.title}</td>
                  <td className="hidden sm:table-cell">{b.author || "—"}</td>
                  <td className="text-right">{b.copies}</td>
                  <td className="text-right">{b.copies - onLoan(b.id)}</td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={`Delete ${b.title}`}
                      onClick={() => {
                        if (onLoan(b.id) > 0) {
                          toast.error("This book is still lent out.");
                          return;
                        }
                        if (!window.confirm(`Delete "${b.title}"?`)) return;
                        update((x) => ({
                          ...x,
                          books: x.books.filter((v) => v.id !== b.id),
                          loans: x.loans.filter((v) => v.bookId !== b.id),
                        }));
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
      <AssetRegister />
    </PageShell>
  );
}

function AssetRegister() {
  const s = useAppState();
  const [f, setF] = useState({
    name: "",
    category: ASSET_CATEGORIES[0] as AssetCategory,
    location: "",
    condition: ASSET_CONDITIONS[0] as AssetCondition,
    value: "",
    purchaseDate: "",
    depreciationRatePct: "",
  });
  const [assetQ, setAssetQ] = useState("");
  const visibleAssets = s.assets.filter((a) => {
    const term = assetQ.trim().toLowerCase();
    if (!term) return true;
    return (
      a.name.toLowerCase().includes(term) ||
      a.category.toLowerCase().includes(term) ||
      (a.location ?? "").toLowerCase().includes(term) ||
      a.condition.toLowerCase().includes(term)
    );
  });

  function add(e: FormEvent) {
    e.preventDefault();
    const value = Number(f.value || 0);
    if (!f.name.trim()) {
      toast.error("Enter an asset name.");
      return;
    }
    if (!(value >= 0)) {
      toast.error("Value must be 0 or more.");
      return;
    }
    update((x) => ({
      ...x,
      assets: [
        ...x.assets,
        {
          id: uid(),
          name: f.name.trim(),
          category: f.category,
          location: f.location.trim(),
          condition: f.condition,
          value: round2(value),
          ...(f.purchaseDate ? { purchaseDate: f.purchaseDate } : {}),
          ...(f.depreciationRatePct ? { depreciationRatePct: Number(f.depreciationRatePct) } : {}),
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setF({
      name: "",
      category: ASSET_CATEGORIES[0] as AssetCategory,
      location: "",
      condition: ASSET_CONDITIONS[0] as AssetCondition,
      value: "",
      purchaseDate: "",
      depreciationRatePct: "",
    });
    toast.success("Asset added");
  }

  const total = round2(s.assets.reduce((a, v) => a + v.value, 0));

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>Add asset</CardTitle>
        <form onSubmit={add} className="grid grid-cols-2 gap-3">
          <Field label="Asset name" required className="col-span-2">
            <Input
              className="h-10"
              placeholder="e.g. Student desk"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </Field>
          <Field label="Category" required>
            <NativeSelect
              value={f.category}
              onChange={(e) =>
                setF({ ...f, category: e.target.value as (typeof ASSET_CATEGORIES)[number] })
              }
            >
              {ASSET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Condition" required>
            <NativeSelect
              value={f.condition}
              onChange={(e) =>
                setF({ ...f, condition: e.target.value as (typeof ASSET_CONDITIONS)[number] })
              }
            >
              {ASSET_CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Location">
            <Input
              className="h-10"
              placeholder="e.g. Grade 7 classroom"
              value={f.location}
              onChange={(e) => setF({ ...f, location: e.target.value })}
            />
          </Field>
          <Field label="Value (USD)">
            <Input
              className="h-10"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={f.value}
              onChange={(e) => setF({ ...f, value: e.target.value })}
            />
          </Field>
          <Field label="Purchase date">
            <Input
              className="h-10"
              type="date"
              value={f.purchaseDate}
              onChange={(e) => setF({ ...f, purchaseDate: e.target.value })}
            />
          </Field>
          <Field label="Depreciation rate (% per year)">
            <Input
              className="h-10"
              type="number"
              inputMode="decimal"
              min="0"
              max="100"
              step="0.1"
              placeholder="e.g. 20"
              value={f.depreciationRatePct}
              onChange={(e) => setF({ ...f, depreciationRatePct: e.target.value })}
            />
          </Field>
          <Button type="submit" className="col-span-2 h-10">
            <Package /> Add asset
          </Button>
        </form>
      </Card>
      <Card>
        <CardTitle>
          Asset register ({s.assets.length}) · total value {money(total)}
        </CardTitle>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 pl-9"
            placeholder="Search asset name, category or location"
            value={assetQ}
            onChange={(e) => setAssetQ(e.target.value)}
          />
        </div>
        {visibleAssets.length === 0 ? (
          <EmptyState>
            {s.assets.length === 0 ? "No assets recorded yet." : "No assets match your search."}
          </EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Asset</th>
                <th className="hidden sm:table-cell">Category</th>
                <th className="hidden sm:table-cell">Location</th>
                <th>Condition</th>
                <th className="text-right">Value</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleAssets.map((a) => (
                <tr key={a.id}>
                  <td className="font-semibold">{a.name}</td>
                  <td className="hidden sm:table-cell">{a.category}</td>
                  <td className="hidden sm:table-cell">{a.location || "—"}</td>
                  <td
                    className={a.condition === "Needs repair" ? "font-bold text-destructive" : ""}
                  >
                    {a.condition}
                  </td>
                  <td className="whitespace-nowrap text-right font-bold">{money(a.value)}</td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={`Delete ${a.name}`}
                      onClick={() => {
                        if (!window.confirm(`Delete asset "${a.name}"?`)) return;
                        update((x) => ({ ...x, assets: x.assets.filter((v) => v.id !== a.id) }));
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
